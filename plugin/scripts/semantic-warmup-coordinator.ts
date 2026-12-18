// semantic-warmup-coordinator.ts — the HOST-LEVEL coordinator process for a coordinated semantic
// warmup across several Quay workspaces (task gap-quay-multi-workspace-warmup-coordinator, GOAL-920).
//
// ── WHAT PROBLEM THIS ANSWERS ──────────────────────────────────────────────────────────────────
// The single-workspace drain (`quay semantic warmup start`) is bounded by ITS OWN declared
// concurrency. Pointing four cold projects at it starts four independent drains, and nothing on the
// host bounds their SUM — four projects configured for 16 can launch 64 Claude subprocesses. This
// process owns the missing thing: ONE host-wide budget shared by every coordinated workspace.
//
// ── THE SHAPE OF A COORDINATED RUN ────────────────────────────────────────────────────────────
// The host-level run carrier (`<hostRoot>/.quay/semantic-cache/warmup-projects/<runId>/`) is written
// by the PRODUCT layer (`packages/quay/src/cli/semantic-warmup.ts`) and holds the frozen manifest:
// every workspace's declared root, its REALPATH pin, its model namespace and its concurrency
// readings. It holds NO per-section progress — that would be a second copy of a fact each workspace
// already owns.
//
// Per workspace this process:
//   1. re-verifies the REALPATH pin (a symlink retargeted since `start` is isolated by name — the
//      coordinator never silently warms a different tree);
//   2. resolves THAT workspace's launcher role/model from ITS OWN `.quay/profiles.yml` (each project
//      keeps its own Claude profile — the 「configured launcher profile」 the task names);
//   3. creates a workspace-local warmup run on first use (`createWarmupRun`) or REUSES the one the
//      frozen host manifest names on resume. ⛔ The workspace's own journal stays authoritative: a
//      resumed coordinated run reads it back and spends ZERO calls on completed sections;
//   4. drains it with `runWarmupDrain` behind a slot acquired from the shared scheduler, so the sum
//      of in-flight calls across ALL workspaces never exceeds `global_max_concurrency` and no
//      workspace exceeds `workspace_max_concurrency`.
//
// ── ISOLATION (a broken workspace must not take the run down) ────────────────────────────────
// A workspace whose task store cannot be read, whose launcher cannot be resolved, whose drain
// throws, or whose root was retargeted is marked (its own `state` + `reason`) and the OTHERS KEEP
// DRAINING. Nothing about one workspace's failure is written into another's carriers.
//
// ── WHAT IT REFUSES TO CLAIM ─────────────────────────────────────────────────────────────────
// After the drains finish, each workspace is re-scanned (`planWarmup`) and its remaining eligible
// section count is RECORDED. A workspace is COMPLETE only when its own coverage is complete AND
// that post-run count is EXACTLY 0; an unmeasured count is `null`, never 0, and never complete.
//
// ⛔ `packages/**` must not import `plugin/**` — this file is the PROCESS boundary in the other
// direction (plugin → product is allowed): it owns the launcher, the product layer owns the
// carriers. `--plan` is the zero-model-call sibling: it reports what a run WOULD do and writes
// nothing.

import fs from "node:fs";
import path from "node:path";
import {
  appendProjectsJournal,
  canonicalizeProjectsManifest,
  createWarmupRun,
  mutateProjectsRun,
  planWarmup,
  planWarmupProjects,
  readProjectsRun,
  readWarmupRun,
  readWarmupSnapshot,
  runWarmupDrain,
  warmupStatus,
  type CanonicalProjectsManifest,
  type ProjectsRunDocument,
  type ProjectsRunWorkspace,
  type ProjectsWorkspaceRead,
  type ProjectsWorkspaceReader,
  type WarmupCallFn,
  type WarmupCallResult,
} from "../../packages/quay/src/cli/semantic-warmup.ts";
import type { TaskLike } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import { createGlobalSlotScheduler, withGlobalSlot, type GlobalSlotScheduler } from "./semantic-warmup-global-slot.ts";
import { EXTRACTION_ROLE, makeWarmupDrainCallFn } from "./task-semantic-routine.ts";
import { isDirectEntrySafe } from "./gate-script-base.ts";
import { loadProfiles, resolveRole } from "./profile-policy.ts";

// ── the launcher resolution (per workspace, from ITS OWN profiles.yml) ────────────────────────
export interface WorkspaceLauncherReading {
  role: string;
  model: string | null;
  launcher: string | null;
  error: string | null;
}

/**
 * Resolve the extraction ROLE for ONE workspace from that workspace's own `.quay/profiles.yml`.
 * ⛔ A missing/invalid profiles.yml is a NAMED failure for that workspace only (the profile is a
 * per-project policy file: a project without one cannot be warmed through a launcher, and saying so
 * must not stop the other projects).
 */
export function resolveWorkspaceLauncher(root: string): WorkspaceLauncherReading {
  try {
    const config = loadProfiles(root);
    const resolved = resolveRole(config, EXTRACTION_ROLE) as unknown as { model?: string | null; launcher?: string | null };
    return { role: EXTRACTION_ROLE, model: resolved.model ?? null, launcher: resolved.launcher ?? null, error: null };
  } catch (e) {
    return { role: EXTRACTION_ROLE, model: null, launcher: null, error: `launcher profile unresolved: ${(e as Error).message}` };
  }
}

// ── per-workspace task reading (the provider ABI of THAT workspace) ───────────────────────────
async function readWorkspaceTasks(ws: { name: string; rootGiven: string; realRoot: string }): Promise<ProjectsWorkspaceRead> {
  const { loadConfig } = await import("../../packages/quay/src/config.ts");
  const { connectResolvedProvider } = await import("../../packages/quay/src/provider-connect.ts");
  const { readTaskSnapshot } = await import("../../packages/quay/src/semantic/report-plan.ts");
  let client: { close: () => Promise<void> } | null = null;
  try {
    const cfg = loadConfig(ws.realRoot);
    const conn = await connectResolvedProvider(cfg, undefined);
    client = conn.client as unknown as { close: () => Promise<void> };
    const snapshot = await readTaskSnapshot(conn.client);
    return { ok: true, tasks: snapshot.tasks as TaskLike[], provider: (conn.provider as { id?: string } | null)?.id ?? null, reason: null };
  } catch (e) {
    return { ok: false, tasks: [], provider: null, reason: (e as Error).message };
  } finally {
    try { await client?.close(); } catch { /* already closed / never opened */ }
  }
}

// ── the coordinator ──────────────────────────────────────────────────────────────────────────
export interface CoordinatorDeps {
  /** Test seam: the per-workspace task reader (default = that workspace's Provider ABI). */
  readWorkspace?: ProjectsWorkspaceReader;
  /** Test seam: the model call for one workspace (default = that workspace's real launcher). */
  makeCallFn?: (ws: ProjectsRunWorkspace) => WarmupCallFn;
  /** Test seam: the launcher reading (default = that workspace's own profiles.yml). */
  resolveLauncher?: (ws: ProjectsRunWorkspace) => WorkspaceLauncherReading;
  /** Test seam: an already-created scheduler. */
  scheduler?: GlobalSlotScheduler;
  /** Test/bounded seam: bound the number of rounds this invocation runs (the run stays `running`). */
  maxRounds?: number;
  /** A hard budget on STARTED model calls for this invocation; the rest is deferred (named). */
  callBudget?: number;
  /** How often the host-level lifecycle is re-read while draining (ms). */
  pollIntervalMs?: number;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface CoordinatorWorkspaceOutcome {
  name: string;
  state: ProjectsRunWorkspace["state"];
  reason: string | null;
  warmupRunId: string | null;
  calls: number;
  completed: number;
  total: number;
  remainingEligible: number | null;
  coverageComplete: boolean;
}

export interface CoordinatorOutcome {
  runId: string;
  evaluated: boolean;
  state: ProjectsRunDocument["state"];
  terminalReason: string | null;
  reason: string | null;
  workspaces: CoordinatorWorkspaceOutcome[];
  readings: ProjectsRunDocument["readings"];
  summary: string | null;
}

interface CallBudget {
  remaining: number | null;
  abortAll: () => void;
}

/**
 * A call wrapper that (a) spends ONE shared slot per model call, (b) counts the calls started by
 * this invocation, and (c) stops STARTING calls once the host-wide `callBudget` is spent. ⛔ It must
 * not fail a call that never began: the drain re-checks its abort signal BETWEEN batches and
 * DEFERS what it did not start, so exhausting the budget leaves deferred work (named), never
 * fabricated attempt failures.
 */
function slotBoundCallFn(base: WarmupCallFn, scheduler: GlobalSlotScheduler, workspace: string, budget: CallBudget): WarmupCallFn {
  return async (prompt, ctx): Promise<WarmupCallResult> => {
    if (budget.remaining !== null && budget.remaining <= 0) {
      budget.abortAll();
      return {
        ok: false,
        body: null,
        reason: "CALL_BUDGET_EXHAUSTED: the coordinated run's call budget is spent — the remaining batches are deferred, not failed",
        status: null,
        usage: { turns: null, durationMs: null, costUsd: null },
        argv: null,
        wallMs: 0,
      };
    }
    if (budget.remaining !== null) budget.remaining -= 1;
    return withGlobalSlot(scheduler, workspace, () => base(prompt, ctx));
  };
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function emptyReadings(): ProjectsRunDocument["readings"] {
  return { peakGlobalInFlight: 0, peakPerWorkspace: {}, admissions: 0, maxWaitAdmissions: 0, globalMaxConcurrency: 0, workspaceMaxConcurrency: 0 };
}

function mergePeaks(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [name, peak] of Object.entries(b)) out[name] = Math.max(out[name] ?? 0, peak);
  return out;
}

/**
 * Re-scan ONE workspace after its drain and count what is STILL eligible (sections whose extraction
 * is missing). `null` means NOT MEASURED (the store could not be read) — never 0: 「I could not
 * look」 and 「nothing is left」 must not share a value.
 */
async function measureRemainingEligible(
  ws: ProjectsRunWorkspace,
  readWorkspace: ProjectsWorkspaceReader,
  batchSize: number,
): Promise<number | null> {
  const readResult = await readWorkspace({ name: ws.name, rootGiven: ws.rootGiven, realRoot: ws.realRoot });
  if (!readResult.ok) return null;
  try {
    const plan = planWarmup({ root: ws.realRoot, tasks: readResult.tasks, servedModel: ws.servedModel, batchSize, snapshotSource: readResult.provider ?? undefined });
    return plan.evaluated ? plan.counts.eligible : null;
  } catch {
    return null;
  }
}

interface PreparedWorkspace {
  ws: ProjectsRunWorkspace;
  callFn: WarmupCallFn | null;
  controller: AbortController | null;
  state: ProjectsRunWorkspace["state"];
  reason: string | null;
}

/**
 * Run (or resume) ONE coordinated warmup. Reconstructs every workspace's progress from the
 * workspace's OWN carrier, drains the workspaces concurrently behind one shared slot scheduler, and
 * writes the host-level readings + the closing summary.
 */
export async function runWarmupCoordinator(hostRoot: string, runId: string, deps: CoordinatorDeps = {}): Promise<CoordinatorOutcome> {
  const now = deps.now ?? (() => new Date());
  const readWorkspace = deps.readWorkspace ?? readWorkspaceTasks;
  const resolveLauncher = deps.resolveLauncher ?? ((ws: ProjectsRunWorkspace) => resolveWorkspaceLauncher(ws.realRoot));
  const read = readProjectsRun(hostRoot, runId);
  if (!read.present) return { runId, evaluated: false, state: "failed", terminalReason: "run-missing", reason: `no coordinated run '${runId}' under ${hostRoot}`, workspaces: [], readings: emptyReadings(), summary: null };
  if (read.error !== null || read.run === null) return { runId, evaluated: false, state: "failed", terminalReason: "run-unreadable", reason: read.error, workspaces: [], readings: emptyReadings(), summary: null };
  const run = read.run;
  if (run.state === "cancelled" || run.state === "completed" || run.state === "failed") {
    return {
      runId,
      evaluated: true,
      state: run.state,
      terminalReason: run.terminalReason,
      reason: `the coordinated run already reached its terminal (${run.state}${run.terminalReason ? `: ${run.terminalReason}` : ""})`,
      workspaces: [],
      readings: run.readings,
      summary: run.summary,
    };
  }
  if (run.state === "paused") {
    return { runId, evaluated: true, state: "paused", terminalReason: run.terminalReason, reason: "the coordinated run is paused — `semantic warmup projects resume` continues it", workspaces: [], readings: run.readings, summary: run.summary };
  }

  // ── the single-coordinator guard: a LIVE runner for this run is a refusal, reported by name ───
  const priorPid = run.runner?.pid ?? null;
  if (priorPid !== null && priorPid !== process.pid && pidAlive(priorPid)) {
    return { runId, evaluated: true, state: "running", terminalReason: null, reason: `another coordinator process (pid ${priorPid}) is already running this coordinated run`, workspaces: [], readings: run.readings, summary: run.summary };
  }

  const scheduler = deps.scheduler ?? createGlobalSlotScheduler({ globalCap: run.config.globalMaxConcurrency, workspaceCap: run.config.workspaceMaxConcurrency });
  const controllers: AbortController[] = [];
  const budget: CallBudget = { remaining: deps.callBudget ?? run.config.callBudget ?? null, abortAll: () => { for (const c of controllers) c.abort(); } };
  const maxRounds = deps.maxRounds ?? run.config.maxRounds ?? undefined;
  const batchSize = run.config.batchSize;

  const claimed = mutateProjectsRun(hostRoot, runId, (r) => {
    r.runner = { pid: process.pid, argv: [process.execPath, ...process.argv.slice(1)], startedAt: now().toISOString(), error: null };
  }, now);
  if (!claimed) return { runId, evaluated: false, state: "failed", terminalReason: "run-missing", reason: `coordinated run '${runId}' disappeared before the coordinator claimed it`, workspaces: [], readings: emptyReadings(), summary: null };

  // ── per-workspace preparation (sequential: one provider connection at a time) ────────────────
  const prepared: PreparedWorkspace[] = [];
  for (const ws of claimed.workspaces) {
    // (1) REALPATH pin — a retargeted root is isolated by NAME, never silently warmed.
    let resolved: string | null = null;
    try {
      resolved = fs.realpathSync(path.resolve(ws.rootGiven));
    } catch {
      resolved = null;
    }
    if (resolved !== ws.realRoot) {
      const reason = resolved === null
        ? `the frozen root no longer resolves: ${ws.rootGiven} (frozen realRoot ${ws.realRoot})`
        : `the frozen root now resolves to ${resolved}, not the frozen realRoot ${ws.realRoot} — refusing to retarget`;
      prepared.push({ ws, callFn: null, controller: null, state: "root-retargeted", reason });
      continue;
    }
    // (2) launcher, from THIS workspace's own profiles.yml
    const launcher = resolveLauncher(ws);
    if (launcher.error !== null) {
      prepared.push({ ws, callFn: null, controller: null, state: "failed", reason: launcher.error });
      continue;
    }
    // (3) the workspace-local warmup run: created once, REUSED on resume (its journal is the
    //     resume witness, so a restart never replays a completed section).
    let warmupRunId = ws.warmupRunId;
    if (warmupRunId === null) {
      const readResult = await readWorkspace({ name: ws.name, rootGiven: ws.rootGiven, realRoot: ws.realRoot });
      if (!readResult.ok) {
        prepared.push({ ws, callFn: null, controller: null, state: "failed", reason: `task store unreadable: ${readResult.reason ?? "unknown"}` });
        continue;
      }
      try {
        const created = createWarmupRun({
          root: ws.realRoot,
          tasks: readResult.tasks,
          servedModel: ws.servedModel,
          batchSize,
          maxConcurrency: ws.ceiling,
          snapshotSource: readResult.provider ?? undefined,
        });
        warmupRunId = created.runId;
      } catch (e) {
        prepared.push({ ws, callFn: null, controller: null, state: "failed", reason: `workspace warmup run could not be created: ${(e as Error).message}` });
        continue;
      }
    }
    const snap = readWarmupSnapshot(ws.realRoot, warmupRunId);
    const workspaceRun = readWarmupRun(ws.realRoot, warmupRunId);
    const baseCall = deps.makeCallFn ? deps.makeCallFn(ws) : makeWarmupDrainCallFn(ws.realRoot);
    const controller = new AbortController();
    controllers.push(controller);
    if (deps.signal) {
      if (deps.signal.aborted) controller.abort();
      else deps.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }
    const callFn = slotBoundCallFn(baseCall, scheduler, ws.name, budget);
    // A workspace whose run already reached a terminal is not re-drained; it is REPORTED (and its
    // remaining eligible count is measured below, so a resumed run still settles honestly).
    const alreadyTerminal = workspaceRun.run !== null && workspaceRun.run.state !== "running" && workspaceRun.run.state !== "paused";
    const state: ProjectsRunWorkspace["state"] = !snap.snapshot
      ? "failed"
      : alreadyTerminal
        ? workspaceRun.run?.state === "completed" ? "completed" : workspaceRun.run?.state === "cancelled" ? "cancelled" : "failed"
        : "running";
    const reason = !snap.snapshot
      ? `workspace snapshot unreadable: ${snap.error ?? "absent"}`
      : alreadyTerminal
        ? `the workspace warmup run is already ${workspaceRun.run?.state}${workspaceRun.run?.terminalReason ? ` (${workspaceRun.run.terminalReason})` : ""}`
        : null;
    mutateProjectsRun(hostRoot, runId, (r) => {
      const rec = r.workspaces.find((w) => w.name === ws.name);
      if (!rec) return;
      rec.warmupRunId = warmupRunId;
      rec.launcher = { role: launcher.role, model: launcher.model, launcher: launcher.launcher, error: null };
      rec.state = state;
      rec.reason = reason;
      rec.startedAt = rec.startedAt ?? now().toISOString();
      rec.snapshot = snap.snapshot
        ? { tasks: snap.snapshot.counts.tasks, sections: snap.snapshot.counts.sections, eligible: snap.snapshot.counts.eligible, workspaceScope: snap.snapshot.workspaceScope, frozenAt: snap.snapshot.frozenAt }
        : null;
    }, now);
    appendProjectsJournal(hostRoot, runId, { t: "workspace-start", name: ws.name, warmupRunId, at: now().toISOString() });
    const fresh = readProjectsRun(hostRoot, runId).run?.workspaces.find((w) => w.name === ws.name) ?? ws;
    prepared.push({ ws: fresh, callFn: state === "running" ? callFn : null, controller, state, reason });
  }

  // ── the host-level lifecycle watcher: `pause` / `cancel` from another process is the stop channel
  const pollMs = Math.max(20, Math.trunc(deps.pollIntervalMs ?? 250));
  const watcher = setInterval(() => {
    const live = readProjectsRun(hostRoot, runId);
    if (!live.run || live.run.state !== "running") for (const c of controllers) c.abort();
  }, pollMs);
  if (typeof watcher.unref === "function") watcher.unref();

  // ── drain every prepared workspace CONCURRENTLY (each behind its own controller) ─────────────
  const outcomes: CoordinatorWorkspaceOutcome[] = [];
  try {
    await Promise.all(
      prepared.map(async (item, index) => {
        const warmupRunId = item.ws.warmupRunId;
        if (item.callFn === null || warmupRunId === null) {
          const remaining = item.state === "completed" ? await measureRemainingEligible(item.ws, readWorkspace, batchSize) : null;
          outcomes[index] = {
            name: item.ws.name,
            state: item.state,
            reason: item.reason,
            warmupRunId,
            calls: 0,
            completed: 0,
            total: item.ws.snapshot?.eligible ?? 0,
            remainingEligible: remaining,
            coverageComplete: item.state === "completed" && remaining === 0,
          };
          mutateProjectsRun(hostRoot, runId, (r) => {
            const rec = r.workspaces.find((w) => w.name === item.ws.name);
            if (!rec) return;
            rec.state = item.state;
            rec.reason = item.reason;
            rec.remainingEligible = remaining;
            rec.endedAt = now().toISOString();
          }, now);
          appendProjectsJournal(hostRoot, runId, { t: "workspace-end", name: item.ws.name, state: item.state, calls: 0, completed: 0, at: now().toISOString() });
          return;
        }
        let drainError: string | null = null;
        try {
          await runWarmupDrain(item.ws.realRoot, warmupRunId, {
            callFn: item.callFn,
            maxRounds,
            runnerArgv: [process.execPath, ...process.argv.slice(1)],
            signal: item.controller?.signal,
            now,
          });
        } catch (e) {
          drainError = (e as Error).message;
        }
        // ⛔ The workspace's own carrier is the reading — never this process's in-memory count.
        const status = warmupStatus(item.ws.realRoot, warmupRunId);
        const remaining = await measureRemainingEligible(item.ws, readWorkspace, batchSize);
        const doc = status.document;
        const coverageComplete = doc?.coverage.complete === true && remaining === 0;
        const state: ProjectsRunWorkspace["state"] = drainError !== null
          ? "failed"
          : doc === null
            ? "failed"
            : doc.state === "completed"
              ? (coverageComplete ? "completed" : "incomplete")
              : doc.state === "failed"
                ? "failed"
                : doc.state === "cancelled"
                  ? "cancelled"
                  : "running";
        const reason = drainError !== null
          ? `the drain threw: ${drainError}`
          : doc === null
            ? `the workspace warmup run is unreadable: ${status.error ?? "absent"}`
            : coverageComplete
              ? null
              : doc.coverage.reasons.join("; ");
        outcomes[index] = {
          name: item.ws.name,
          state,
          reason,
          warmupRunId,
          calls: doc?.calls ?? 0,
          completed: doc?.completed ?? 0,
          total: doc?.total ?? 0,
          remainingEligible: remaining,
          coverageComplete,
        };
        mutateProjectsRun(hostRoot, runId, (r) => {
          const rec = r.workspaces.find((w) => w.name === item.ws.name);
          if (!rec) return;
          rec.state = state;
          rec.reason = reason;
          rec.remainingEligible = remaining;
          rec.progress = doc === null
            ? null
            : { calls: doc.calls, completed: doc.completed, total: doc.total, failed: doc.failed, deferred: doc.deferred, coverageComplete };
          rec.endedAt = now().toISOString();
        }, now);
        appendProjectsJournal(hostRoot, runId, { t: "workspace-end", name: item.ws.name, state, calls: doc?.calls ?? 0, completed: doc?.completed ?? 0, at: now().toISOString() });
      }),
    );
  } finally {
    clearInterval(watcher);
  }
  // Any prepared workspace that produced no outcome is a NAMED failure rather than an absent row.
  for (let i = 0; i < prepared.length; i += 1) {
    if (outcomes[i]) continue;
    outcomes[i] = {
      name: prepared[i].ws.name,
      state: "failed",
      reason: "the coordinator produced no outcome for this workspace",
      warmupRunId: prepared[i].ws.warmupRunId,
      calls: 0,
      completed: 0,
      total: 0,
      remainingEligible: null,
      coverageComplete: false,
    };
  }

  // ── settle the host run head ────────────────────────────────────────────────────────────────
  const readingsNow = scheduler.readings();
  const peaksNow: Record<string, number> = {};
  for (const [name, row] of Object.entries(readingsNow.perWorkspace)) peaksNow[name] = row.peak;
  mutateProjectsRun(hostRoot, runId, (r) => {
    r.readings = {
      peakGlobalInFlight: Math.max(r.readings.peakGlobalInFlight, readingsNow.peak),
      peakPerWorkspace: mergePeaks(r.readings.peakPerWorkspace, peaksNow),
      admissions: readingsNow.admissions,
      maxWaitAdmissions: Math.max(r.readings.maxWaitAdmissions, readingsNow.maxWaitAdmissions),
      globalMaxConcurrency: r.config.globalMaxConcurrency,
      workspaceMaxConcurrency: r.config.workspaceMaxConcurrency,
    };
  }, now);
  const live = readProjectsRun(hostRoot, runId).run;
  const lifecycle = live?.state ?? "running";
  const completedNames = outcomes.filter((o) => o.coverageComplete).map((o) => o.name);
  const failedNames = outcomes.filter((o) => o.state === "failed" || o.state === "root-retargeted" || o.state === "cancelled").map((o) => o.name);
  const incompleteNames = outcomes.filter((o) => !o.coverageComplete && !failedNames.includes(o.name)).map((o) => o.name);
  const notEvaluatedNames = (live?.notEvaluated ?? []).map((r) => r.name);
  const allSettled = outcomes.every((o) => o.state !== "running" && o.state !== "pending");
  // Terminal choice: an operator's lifecycle command that landed during the drain WINS. Otherwise
  // a run whose workspaces all reached a terminal is decided by whether EVERY workspace is complete;
  // a bounded invocation that left a workspace still draining stays `running` (resumable).
  const state: ProjectsRunDocument["state"] =
    lifecycle === "paused" || lifecycle === "cancelled"
      ? lifecycle
      : allSettled
        ? failedNames.length === 0 && incompleteNames.length === 0 && notEvaluatedNames.length === 0 && completedNames.length > 0 ? "completed" : "failed"
        : "running";
  const terminalReason: string | null = state === "completed"
    ? "projects-drained"
    : state === "failed"
      ? failedNames.length > 0 ? "workspace-failed" : incompleteNames.length > 0 ? "incomplete" : "no-workspace-drained"
      : state === "cancelled" ? "cancelled" : null;
  const summary = `projects=${outcomes.length + notEvaluatedNames.length} complete=[${completedNames.join(", ")}] incomplete=[${incompleteNames.join(", ")}] failed=[${failedNames.join(", ")}] not-evaluated=[${notEvaluatedNames.join(", ")}] peak-global=${live?.readings.peakGlobalInFlight ?? 0}/${live?.config.globalMaxConcurrency ?? 0} per-workspace-cap=${live?.config.workspaceMaxConcurrency ?? 0}`;
  mutateProjectsRun(hostRoot, runId, (r) => {
    r.summary = summary;
    r.verdict = { complete: completedNames, incomplete: incompleteNames, failed: failedNames, notEvaluated: notEvaluatedNames };
    if (r.state === "running" && state !== "running") {
      r.state = state;
      r.terminalReason = terminalReason;
    }
  }, now);
  appendProjectsJournal(hostRoot, runId, { t: "run-end", state, terminalReason, at: now().toISOString() });

  return {
    runId,
    evaluated: true,
    state,
    terminalReason,
    reason: state === "failed" ? summary : null,
    workspaces: outcomes,
    readings: live?.readings ?? emptyReadings(),
    summary,
  };
}

// ── the zero-model-call plan (what a coordinated run WOULD do) ────────────────────────────────
export interface CoordinatorPlanOptions {
  hostRoot: string;
  manifestPath: string;
  readWorkspace?: ProjectsWorkspaceReader;
  globalMaxConcurrency?: number;
  workspaceMaxConcurrency?: number;
  batchSize?: number;
  now?: () => Date;
}

/**
 * The plugin-side plan: the product layer computes the snapshot / cache / slot readings, and THIS
 * side adds the one reading product cannot produce — each workspace's launcher role/model, resolved
 * from its own `.quay/profiles.yml`. A workspace whose profile does not resolve is a named
 * not-evaluated row, exactly as it would be at run time.
 */
export async function planProjects(options: CoordinatorPlanOptions): Promise<Record<string, unknown>> {
  const { readProjectsManifest } = await import("../../packages/quay/src/cli/semantic-warmup.ts");
  const manifestRead = await readProjectsManifest(options.manifestPath);
  if (!manifestRead.present) return { command: "semantic warmup projects plan", evaluated: false, reason: `no manifest at ${options.manifestPath}` };
  if (manifestRead.error !== null || manifestRead.document === null) return { command: "semantic warmup projects plan", evaluated: false, reason: manifestRead.error };
  const document = {
    ...manifestRead.document,
    globalMaxConcurrency: options.globalMaxConcurrency ?? manifestRead.document.globalMaxConcurrency,
    workspaceMaxConcurrency: options.workspaceMaxConcurrency ?? manifestRead.document.workspaceMaxConcurrency,
    batchSize: options.batchSize ?? manifestRead.document.batchSize,
  };
  const canonical: CanonicalProjectsManifest = await canonicalizeProjectsManifest(document, { manifestPath: options.manifestPath });
  const plan = await planWarmupProjects({ hostRoot: options.hostRoot, manifest: canonical, readWorkspace: options.readWorkspace, now: options.now });
  const launchers: Record<string, WorkspaceLauncherReading> = {};
  const notEvaluated = [...plan.notEvaluated];
  for (const ws of canonical.workspaces) {
    if (canonical.refusals.some((r) => r.entries.includes(ws.index))) continue;
    const launcher = resolveWorkspaceLauncher(ws.realRoot);
    launchers[ws.name] = launcher;
    if (launcher.error !== null) notEvaluated.push({ index: ws.index, name: ws.name, rootGiven: ws.rootGiven, code: "invalid-workspace-config", reason: launcher.error });
  }
  return { ...plan, launchers, notEvaluated, launcherResolution: { evaluated: true, reason: null } };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
function usage(): void {
  process.stderr.write(
    "Usage: semantic-warmup-coordinator.ts --run <coordinatedRunId> --root <hostWorkspace> [--json]\n" +
      "       semantic-warmup-coordinator.ts --plan --manifest <path> --root <hostWorkspace> [--json]\n",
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
  if (!rootArg) { usage(); return 2; }
  const hostRoot = path.resolve(rootArg);

  if (args.includes("--plan")) {
    const manifestPath = flagValue(args, "--manifest");
    if (!manifestPath) { usage(); return 2; }
    const document = await planProjects({ hostRoot, manifestPath: path.resolve(manifestPath) });
    const evaluated = document["evaluated"] === true;
    if (json) process.stdout.write(JSON.stringify(document, null, 2) + "\n");
    else process.stdout.write(`${evaluated ? "plan evaluated" : "plan NOT EVALUATED"}\n`);
    return evaluated ? 0 : 3;
  }

  const runId = flagValue(args, "--run");
  if (!runId) { usage(); return 2; }
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const outcome = await runWarmupCoordinator(hostRoot, runId, { signal: controller.signal });
  if (json) process.stdout.write(JSON.stringify(outcome, null, 2) + "\n");
  else process.stdout.write(`semantic warmup projects ${runId}: ${outcome.state}${outcome.terminalReason ? ` (${outcome.terminalReason})` : ""} — ${outcome.summary ?? outcome.reason ?? ""}\n`);
  return outcome.evaluated && outcome.state !== "failed" ? 0 : 1;
}

if (isDirectEntrySafe("semantic-warmup-coordinator")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}

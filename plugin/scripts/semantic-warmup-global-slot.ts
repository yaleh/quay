// semantic-warmup-global-slot.ts — the HOST-LEVEL slot scheduler for a coordinated multi-workspace
// semantic warmup (task gap-quay-multi-workspace-warmup-coordinator, GOAL-920).
//
// ── WHAT PROBLEM THIS ANSWERS ──────────────────────────────────────────────────────────────────
// A workspace-local warmup cap does not multiply safely: four projects each configured for
// concurrency 16 can launch 64 Claude subprocesses on one host. The coordinator therefore owns ONE
// host-level budget with two HARD ceilings:
//
//   globalCap      the total in-flight model calls across EVERY coordinated workspace (default 16)
//   workspaceCap   the per-workspace ceiling, whatever the global cap still allows (default 8)
//
// A workspace's own declared concurrency is its CEILING (how many calls it would ever want); the
// share it is GUARANTEED under contention is `min(ceiling, floor(globalCap / activeWorkspaces))`.
// Slots a workspace is not asking for are LENT to the others — that is what lets one cold project
// drain at 8 while the other projects are idle, instead of being pinned to a fair-share fraction
// forever.
//
// ── WHY THIS IS A PLUGIN MODULE (not product) ───────────────────────────────────────────────────
// The scheduler runs INSIDE the coordinator process — the process that owns the launcher (it
// imports `task-semantic-routine.ts`'s `makeWarmupDrainCallFn`). `packages/**` must never import
// `plugin/**` (the import-graph reverse-edge ratchet), so the product layer only ever states the
// same two numbers as DECLARED plan readings; the mechanism lives here, on the launcher side.
//
// ── THE ADMISSION RULE (one rule, three properties) ─────────────────────────────────────────────
// On every request and every release, admit the waiter with the FEWEST in-flight calls for its own
// workspace, ties broken by arrival order, while both ceilings hold. That single rule produces:
//   lending   a lone active workspace reaches its own ceiling (nothing else is competing)
//   fairness  a starved workspace (0 in flight) always outranks a busy one (n>0), so it is admitted
//             on the very next freed slot — its wait is bounded by ONE completion, not by luck
//   leveling  under sustained contention every active workspace converges to the same in-flight
//             count, i.e. to the fair share the plan document reports as `effectiveConcurrency`
//
// ── THE READINGS (all DIRECT quantities, 硬规则 4b) ─────────────────────────────────────────────
// `peakGlobal` / `peakPerWorkspace` are updated at ADMISSION (the moment a call becomes in-flight),
// never inferred from call durations; `maxWaitAdmissions` counts slot grants a request waited
// through, so 「this workspace was starved」 is a number, not a feeling. Nothing here reads the
// clock: the fairness proof is order-based and therefore reproducible.

/** The two hard ceilings. Both are DECLARED (a manifest / the coordinator), never host-derived:
 *  this budget is an operator decision about how much of the host one coordinated run may use. */
export interface GlobalSlotConfig {
  globalCap: number;
  workspaceCap: number;
}

/** A granted slot. `release()` is idempotent (a second call is counted as `doubleReleases` and
 *  changes no reading — a double release must never free someone else's slot). */
export interface SlotLease {
  readonly workspace: string;
  readonly id: number;
  readonly released: boolean;
  release(): void;
}

export interface WorkspaceSlotReading {
  inFlight: number;
  peak: number;
  granted: number;
  waiting: number;
  /** The largest number of slot ADMISSIONS any request of this workspace waited through. */
  maxWaitAdmissions: number;
}

export interface SlotReadings {
  globalCap: number;
  workspaceCap: number;
  inFlight: number;
  peak: number;
  granted: number;
  waiting: number;
  admissions: number;
  maxWaitAdmissions: number;
  doubleReleases: number;
  perWorkspace: Record<string, WorkspaceSlotReading>;
}

interface Waiter {
  workspace: string;
  seq: number;
  enqueuedAdmissions: number;
  resolve: (lease: SlotLease) => void;
}

export class GlobalSlotScheduler {
  readonly globalCap: number;
  readonly workspaceCap: number;
  private readonly waiters: Waiter[] = [];
  private readonly inFlight = new Map<string, number>();
  private readonly peak = new Map<string, number>();
  private readonly granted = new Map<string, number>();
  private readonly maxWait = new Map<string, number>();
  private globalInFlight = 0;
  private globalPeak = 0;
  private grantCount = 0;
  private seq = 0;
  private leaseSeq = 0;
  private admissions = 0;
  private maxWaitAdmissions = 0;
  private doubleReleaseCount = 0;

  constructor(config: GlobalSlotConfig) {
    // A non-positive / non-integer ceiling is a BROKEN DECLARATION, not 「unlimited」: fail closed.
    const globalCap = Math.trunc(config.globalCap);
    const workspaceCap = Math.trunc(config.workspaceCap);
    if (!Number.isFinite(globalCap) || globalCap < 1) throw new Error(`semantic-warmup-global-slot: globalCap must be a positive integer (got ${JSON.stringify(config.globalCap)})`);
    if (!Number.isFinite(workspaceCap) || workspaceCap < 1) throw new Error(`semantic-warmup-global-slot: workspaceCap must be a positive integer (got ${JSON.stringify(config.workspaceCap)})`);
    this.globalCap = globalCap;
    // A per-workspace ceiling ABOVE the global one cannot bind; record it as the global value so
    // every reading is self-consistent instead of reporting a ceiling it could never grant.
    this.workspaceCap = Math.min(workspaceCap, globalCap);
  }

  /** Ask for one slot. Resolves when admitted (immediately, if both ceilings allow). */
  acquire(workspace: string): Promise<SlotLease> {
    if (typeof workspace !== "string" || workspace.trim() === "") {
      return Promise.reject(new Error("semantic-warmup-global-slot: acquire() requires a non-empty workspace name"));
    }
    return new Promise<SlotLease>((resolve) => {
      this.waiters.push({ workspace, seq: this.seq++, enqueuedAdmissions: this.admissions, resolve });
      this.pump();
    });
  }

  private inFlightOf(workspace: string): number {
    return this.inFlight.get(workspace) ?? 0;
  }

  /** Admit waiters while both ceilings hold. Called on request and on release (one rule). */
  private pump(): void {
    while (this.globalInFlight < this.globalCap) {
      let best: Waiter | null = null;
      for (const waiter of this.waiters) {
        if (this.inFlightOf(waiter.workspace) >= this.workspaceCap) continue;
        if (best === null) { best = waiter; continue; }
        const a = this.inFlightOf(waiter.workspace);
        const b = this.inFlightOf(best.workspace);
        // FEWEST in-flight first (leveling/lending), then arrival order (fair rotation).
        if (a < b || (a === b && waiter.seq < best.seq)) best = waiter;
      }
      if (best === null) return;
      this.waiters.splice(this.waiters.indexOf(best), 1);
      this.admit(best);
    }
  }

  private admit(waiter: Waiter): void {
    const ws = waiter.workspace;
    const next = this.inFlightOf(ws) + 1;
    this.inFlight.set(ws, next);
    this.peak.set(ws, Math.max(this.peak.get(ws) ?? 0, next));
    this.granted.set(ws, (this.granted.get(ws) ?? 0) + 1);
    this.globalInFlight += 1;
    this.globalPeak = Math.max(this.globalPeak, this.globalInFlight);
    this.admissions += 1;
    this.grantCount += 1;
    const waited = this.admissions - 1 - waiter.enqueuedAdmissions;
    this.maxWait.set(ws, Math.max(this.maxWait.get(ws) ?? 0, waited));
    this.maxWaitAdmissions = Math.max(this.maxWaitAdmissions, waited);
    const id = ++this.leaseSeq;
    let released = false;
    const lease: SlotLease = {
      workspace: ws,
      id,
      get released() { return released; },
      release: () => {
        if (released) { this.doubleReleaseCount += 1; return; }
        released = true;
        this.inFlight.set(ws, Math.max(0, this.inFlightOf(ws) - 1));
        this.globalInFlight = Math.max(0, this.globalInFlight - 1);
        this.pump();
      },
    };
    waiter.resolve(lease);
  }

  readings(): SlotReadings {
    const names = new Set<string>([...this.inFlight.keys(), ...this.peak.keys(), ...this.granted.keys()]);
    const perWorkspace: Record<string, WorkspaceSlotReading> = {};
    for (const name of names) {
      perWorkspace[name] = {
        inFlight: this.inFlightOf(name),
        peak: this.peak.get(name) ?? 0,
        granted: this.granted.get(name) ?? 0,
        waiting: this.waiters.filter((w) => w.workspace === name).length,
        maxWaitAdmissions: this.maxWait.get(name) ?? 0,
      };
    }
    return {
      globalCap: this.globalCap,
      workspaceCap: this.workspaceCap,
      inFlight: this.globalInFlight,
      peak: this.globalPeak,
      granted: this.grantCount,
      waiting: this.waiters.length,
      admissions: this.admissions,
      maxWaitAdmissions: this.maxWaitAdmissions,
      doubleReleases: this.doubleReleaseCount,
      perWorkspace,
    };
  }

  /** True when nothing is in flight and nobody is waiting — the coordinator's settle condition. */
  get idle(): boolean {
    return this.globalInFlight === 0 && this.waiters.length === 0;
  }
}

export function createGlobalSlotScheduler(config: GlobalSlotConfig): GlobalSlotScheduler {
  return new GlobalSlotScheduler(config);
}

/** Run `fn` under a granted slot, releasing it even when `fn` throws. THIS is the only shape a
 *  model call may take in a coordinated run: acquiring anywhere else would let an in-flight call
 *  exist that no reading accounts for. */
export async function withGlobalSlot<T>(scheduler: GlobalSlotScheduler, workspace: string, fn: () => Promise<T>): Promise<T> {
  const lease = await scheduler.acquire(workspace);
  try {
    return await fn();
  } finally {
    lease.release();
  }
}

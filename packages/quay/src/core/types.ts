// Provider ABI view-model types (ADR-012 single-source ABI contract).
// All providers (native, github) and Core are type-checked against these
// interfaces via tsc --noEmit; runtime enforcement remains in
// provider-abi-conformance.test.mjs.
//
// ⛔ WHERE THIS FILE LIVES (tasks/gap-src-root-gate-cycle-break): `core/` is the layer BELOW
// `gate/`. It was `packages/quay/src/abi.ts` — a file in the src ROOT that every `gate/**` module
// imported via `../../abi.ts`, i.e. the `gate → ""` half of the `"" ↔ gate` directory cycle
// (`gate → ""` + `"" → gate` = one SCC that dragged gate/shared, gate/factories and gate/config
// into it). `src/abi.ts` remains as a re-export of THIS file so every historical importer (and the
// shipped plugin scripts) keep resolving; `gate/**` imports `core/types.ts` directly.
//
// ⛔ Keep this file a LEAF — it must import nothing (a `core/` module importing the src root would
// re-create the same cycle one directory down).

export interface Task {
  id: string;
  title: string;
  status: 'todo' | 'ready' | 'done' | 'needs-human' | 'superseded';
  role: 'primitive' | 'compound';
  labels: string[];
  parent: string | null;
  children: string[];
  body: string;
  extra: Record<string, unknown>;
  // goal_ac — owning goal AC id (task→AC linkage, G7). Top-level single scalar; null = unset
  // (缺值 = 未查, never conflated with a concrete AC id). gap-webui-goal-task-rollup-via-shared-
  // summary-cache: surfaced in the view-model so provider-agnostic read surfaces (the web UI's
  // /goal rollup) can consume the structured relationship through taskList — previously goal_ac
  // was WRITE-only through the ABI (task_write accepted it, task_list never returned it).
  goal_ac?: string | null;
  // depends_on — prerequisite task ids (relation edge, like parent/children). Optional because a
  // provider may not model it. THREE-STATE by construction (gap-abi-task-view-model-omits-depends-on
  // + 硬规则 6): `undefined`/absent = this provider/task object carries no reading at all;
  // `null` = the task declares NO dependency edge (缺值); `[]` = the task explicitly declares an
  // empty set; a non-empty array = the concrete prerequisite ids. The native provider projects it
  // from the SAME kernel rule the mechanism layer uses (top-level `depends_on:` wins over the
  // legacy `extra.depends_on`), so the edge `task_write` accepts is auditable through
  // `task_get`/`task_list` instead of requiring a grep of `tasks/*.md`.
  depends_on?: string[] | null;
}

// ── Task-status lifecycle vocabulary: the SINGLE source (gap-abi-status-lifecycle-
//    vocab-scattered-no-named-type). The lifecycle words were scattered as raw string
//    literals across ~30 files; consumers now import `TaskStatus` / `TASK_STATUS` /
//    `TASK_STATUSES` / `isTaskStatus` here instead of hardcoding `"done"` etc., and
//    disk-read parse boundaries guard with `isTaskStatus` (fail-closed on illegal
//    values — hard rule 3b: an unreadable value must not look like a valid one).
export type TaskStatus = Task['status'];

/** All valid task-status values, in canonical order (todo → ready → done → terminal). */
export const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'ready', 'done', 'needs-human', 'superseded'];

/** Named status constants so consumers never write a raw lifecycle literal. */
export const TASK_STATUS = {
  TODO: 'todo',
  READY: 'ready',
  DONE: 'done',
  NEEDS_HUMAN: 'needs-human',
  SUPERSEDED: 'superseded',
} as const;

const TASK_STATUS_SET: ReadonlySet<string> = new Set<string>(TASK_STATUSES);

/** Type guard: is `value` one of the five task-status lifecycle words? */
export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && TASK_STATUS_SET.has(value);
}

export interface AdrRecord {
  id: string;
  title: string;
  status: string;
  body: string;
}

// ── Goal view-model (SPEC-goal-mechanism-2026-09-06.md §5.2): the goal store is
//    PROVIDER-BACKED (storage lives in quay-native; Core keeps only this view-model
//    + the delegation shim). GoalRecord mirrors the native store's view-model shape —
//    the goal's criterion is the conjunction of its ACs, so a GOAL record carries no
//    `criterion` (only AC records do); `goal` is the owning GOAL id on AC records.
export interface GoalRecord {
  id: string;
  title: string;
  status: string;
  kind: string;
  goal?: string;
  criterion?: string;
  expect?: string;
  origin?: string;
  evidence?: { at?: string; verdict?: string; reading?: string };
  supersedes: string[];
  supersededBy: string[];
  /** OPT-IN isolation declaration (SPEC-goal-branch-2026-10-03.md §4.1): `true` on a GOAL means its
   *  tasks land on the DERIVED branch `goal/<id>` instead of directly on the landing baseline, so a
   *  direction with a different maturity level stops mixing into `develop`. ⛔ The branch NAME is
   *  never stored or caller-supplied — only this "open or not" gate is. Absent/false = today's
   *  behavior. Locked once the branch exists (§4.11): a goal gets one branch history, no re-open. */
  branch?: boolean;
  body: string;
  updatedAt?: number;
  /** Derived by the PROVIDER (never stored): whether this GOAL's own `status` field may no longer
   *  reflect its children, because a criterion was filed under it while it read `achieved`
   *  (gap-goal-status-stale-achieved-after-new-active-criterion-filed). Declared here because it is
   *  now part of what a provider must be able to REPORT — a GOAL row that could only say `achieved`
   *  made "genuinely closed" and "closed, then re-opened by a new child" the same token, which is
   *  the defect the field exists to remove (hard rule 3b). `state` is three-valued: `clean` /
   *  `stale` / `not-evaluated` — ⛔ an unreadable carrier must never read as `clean`. */
  staleness?: {
    state: "clean" | "stale" | "not-evaluated";
    signals: Array<{
      goalId: string;
      staleSince: string;
      triggeringAcId: string;
      goalStatusAtTime: string;
    }>;
    reason?: string;
  };
}

/** All valid goal-status values (draft → active → achieved / superseded / retired, plus the human
 *  channel `needs-human`). ⛔ `needs-human` is a REAL goal status, not a task-only one: the store
 *  accepts it and it is the most-frequent reopen source (goal-store's transition table records
 *  `needs-human→active` as 3 of 5 observed reopen paths — a human re-arms a record after a ruling).
 *  It was missing here until 2026-09-13, i.e. the ABI **under-declared** the vocabulary: a consumer
 *  validating against this list would reject a status the store produces. This constant is the
 *  single source (ADR-036); goal-store's VALID_GOAL_STATUSES derives from it. */
export const GOAL_STATUSES: readonly string[] = ['draft', 'active', 'achieved', 'superseded', 'retired', 'needs-human'];

// ── Meta view-model (gap-meta-records-should-be-a-first-class-store-kind-not-a-task-label): the
//    meta store is PROVIDER-BACKED like the goal store — Core keeps only this view-model + the
//    delegation shim. A META record is a message SENT TO the meta-driver, whose answer (`reply`)
//    is embedded on the SAME record (proposed → answered lifecycle, never done/achieved/accepted).
export interface MetaRecord {
  id: string;
  title: string;
  status: string;
  handler: string;
  reply?: string | null;
  body: string;
  updatedAt?: number;
}

/** All valid meta-status values (proposed → answered). */
export const META_STATUSES: readonly string[] = ['proposed', 'answered'];

/** task_delete result (gap-abi-missing-commit-delete-dependson-primitives): the native provider's
 *  delete returns an honest, distinguishable shape — `ok:false` (not-found) is a normal result the
 *  Core surface maps to isError, never a silent no-op. */
export interface TaskDeleteResult {
  id: string;
  ok: boolean;
  reason: string;
  committed: boolean;
  propagated: boolean;
}

export interface Manifest {
  [key: string]: unknown;
}

/**
 * A gate verdict — THREE states, ⛔ never a boolean
 * (gap-goal-gate-verdict-single-mapping-not-evaluated).
 *
 * "not-evaluated" is a DISTINCT value from "fail": "this was not measured" must never wear the
 * same output shape as "this is false" (hard rule 3b). Before this type existed, two of the three
 * GateEvent write points in this repo mapped the acceptance runner's result with the binary
 * `ok ? "pass" : "fail"` — so a criterion that TIMED OUT, failed to spawn, or could not be run at
 * all (exit 126/127) was recorded as a claim that the criterion was FALSE. On the live
 * claudecodeui ledger that was 61 timeouts + ~370 exit-127 events (criteria whose scripts no
 * longer exist) among 8185 `fail`s — indistinguishable from a criterion that genuinely said no.
 *
 * ⛔ WHY IT LIVES HERE AND NOT IN `gate/shared/types.ts` (tasks/gap-src-root-gate-cycle-break):
 * the acceptance runner that PRODUCES this value moved to `core/`, and `core/` may not import
 * `gate/` (that would re-create the directory cycle this task removes). The gate function-shape
 * family (`GateVerdict`, `GateDefinition`, `GateFn`) still lives in `gate/shared/types.ts` and
 * re-exports this type, so its public API is unchanged.
 */
export type GateVerdictKind = "pass" | "fail" | "not-evaluated";

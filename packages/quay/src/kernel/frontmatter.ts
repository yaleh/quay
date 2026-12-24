// frontmatter.ts — the ONE complete task-frontmatter YAML parser, a kernel leaf.
//
// ── THE DEFECT THIS CLOSES (task gap-routine-semantic-dedup-scan-parse-frontmatter-completely) ──
// `parseFrontmatterCompletely` existed as TWO byte-identical definitions that shared no import edge:
//   · `packages/quay/src/task-parsing.ts` — the product-side copy (native store `parse()` /
//     MCP `task_check` / goal-ac-write-face)
//   · `plugin/scripts/task-schema.ts`     — the mechanism-side copy (parseTask / readDependsOn /
//     readGoalAc / statusFromFrontmatter and every mechanism consumer of those)
// Both bodies were exactly `return (parseYaml(raw) ?? {});`, pinned together only BEHAVIORALLY
// (`plugin/test/task-parsing-parity.test.mjs`). A semantics change landing on one side only would
// have been caught by that test, but the structural root cause — two bodies to edit — survived.
// A routine `semantic-dedup-scan` finding (`parse-frontmatter-completely`, runId
// `semantic-dedup-scan-1793051606259`) reported the pair as `real-duplication`
// (`byte-identical-body`). This module removes it, following the identical reduction its two
// siblings already took: `kernel/extract-section.ts` (task
// gap-routine-semantic-dedup-scan-extract-section-byte-identical) and
// `kernel/ac-checkbox-count.ts` (task gap-three-pure-judges-kernel-single-def, AC-909).
//
// ── WHY IT LIVES IN `kernel/` (the reachability argument, both sides) ────────────────────────────
// The product layer may NOT import the mechanism layer (`packages/**` → `plugin/**` is the reverse
// edge `plugin/scripts/import-graph-check.ts` ratchets at 0). The kernel is the one location BOTH
// layers can legally import: a kernel file may import nothing outside `kernel/` except bare
// specifiers (`node:*`, npm), so this module has no back-edge and cannot create a cycle. `yaml` is
// a bare npm specifier, so it is permitted here. It ships self-contained —
// `packages/quay/scripts/build-plugin-dist.mjs`'s `coreSrcAliasPlugin` re-points every
// `packages/quay/src/**` specifier onto the real Core source tree and INLINES it into `dist/*.js`
// (the SAME route the sibling kernels already take through `plugin/scripts/task-schema.ts`).
//
// PURE LOGIC — imports one bare npm specifier, no fs, no node builtins, no side effects. Both the
// product bundle and the methodology layer run the SAME function object.
//
// Canonical schema (the TypeScript interface this parser realizes — the complete field set a task
// frontmatter MAY carry; unknown keys are preserved, never dropped):
//
//   interface TaskFrontmatter {
//     id?: string;                 // task id (the storage key; the store falls back to the filename)
//     title?: string;              // human title
//     status?: string;             // todo | ready | done | needs-human | superseded
//     labels?: string[];           // flow `[a, b]` or block `- a`
//     parent?: string | null;      // parent task id (relation edge)
//     children?: string[];         // child task ids (relation edge)
//     depends_on?: string[];       // prerequisite task ids (relation edge; top-level OR legacy extra)
//     goal_ac?: string;            // owning goal AC id (task→AC linkage, G7; top-level single scalar, optional)
//     extra?: {
//       schema?: string;           // "v1" — the schema marker (the grandfather boundary)
//       dirFile?: string;          // projection-scaffolding field (forbidden by assertion A6)
//       dirStatus?: string;        // directive disposition
//       depends_on?: string[];     // legacy home — task_write used to nest it under extra
//       malformed?: string[];      // store-injected diagnosis markers
//       deliveryCriticalSource?: string; // "evidence" | "adhoc" — which source attached the delivery-critical label
//       [key: string]: unknown;
//     };
//     [key: string]: unknown;      // forward-compatible: unknown fields survive the round-trip
//   }
//
// Full YAML semantics (quoting, escapes, nested maps/lists) come from the `yaml` package — the SAME
// parser the native store uses to serialize/validate — so a frontmatter written by store.serialize()
// round-trips byte-identically through every reader. This REPLACES the old lenient hand-parse
// (scalars only) that silently dropped nested extra structures (e.g. `extra.depends_on` read back
// as ""). An EMPTY / null document parses to `{}` (never null), so every projection below can
// destructure without a guard.

import { parse as parseYaml } from "yaml";

export function parseFrontmatterCompletely(frontmatterRaw) {
  return (parseYaml(frontmatterRaw) ?? {});
}

// ── The `depends_on:` projection — ONE precedence rule, TWO result shapes ───────────────────────
// `depends_on` may sit at TOP LEVEL (the canonical home, what `task_write` writes) OR nested under
// legacy `extra: { depends_on: [...] }` (gap-readdepends-on-indented-extra-depends-on); the top level
// wins when both are present. That precedence rule used to live only in the mechanism layer
// (`plugin/scripts/task-schema.ts`), while the NATIVE STORE's view-model — the read face every
// Provider-ABI consumer sees — projected no `depends_on` at all: the edge was writable through
// `task_write` but unreadable through `task_get`/`task_list` (task
// gap-abi-task-view-model-omits-depends-on). Moving the rule here — the one location both the
// product layer (store) and the mechanism layer (task-schema.ts) can import — closes that without a
// second YAML/regex reader: `frontmatterDependsOn` (array shape, `[]` for absent) and
// `frontmatterDependsOnOrNull` (view-model shape, `null` = FIELD ABSENT) are the SAME rule, and the
// `null` arm is what keeps "never declared" distinguishable from "declared empty" (`[]`) — 缺值 ≠ 空
// (硬规则 6 / 3b). Non-array values (a malformed scalar) are not silently coerced into an edge: the
// top-level field is used only when it IS an array, else the legacy nested home is consulted, else
// the field reads as absent — exactly the pre-move behavior of `frontmatterDependsOn`.
// The ONE array normalization — exported because the mechanism layer's projections
// (`plugin/scripts/task-schema.ts` `frontmatterLabels`) hold the BYTE-IDENTICAL private twin of this
// body (finding `as-string-array`, routine `semantic-dedup-scan`: "both bodies are identical, and
// task-schema.ts already imports sibling helpers from frontmatter.ts, so the private copy
// re-declares an existing export"). The plugin layer imports it from here — same reduction
// `frontmatterDependsOn` / `escapeRegExp` already took — so the guard+map+filter rule has one home
// and cannot drift between the product store and the mechanism readers.
export function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x)).filter(Boolean);
}

/**
 * The `depends_on` relation edge, with the absent state PRESERVED.
 *
 * @returns `null` when neither the top-level field nor the legacy `extra.depends_on` home is an
 *   array (the frontmatter never declared the edge); the normalized id array otherwise. An
 *   explicitly written `depends_on: []` returns `[]` — distinguishable from `null`.
 */
export function frontmatterDependsOnOrNull(fm: unknown): string[] | null {
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) return null;
  const record = fm as Record<string, unknown>;
  const nestedRaw = record.extra && typeof record.extra === "object" && !Array.isArray(record.extra)
    ? (record.extra as Record<string, unknown>).depends_on
    : undefined;
  // Top level wins when BOTH are arrays (the canonical home); a non-array top-level value is not an
  // edge, so the legacy home is still consulted — byte-compatible with the pre-move behavior.
  const raw = Array.isArray(record.depends_on) ? record.depends_on : nestedRaw;
  return Array.isArray(raw) ? asStringArray(raw) : null;
}

/**
 * Array-shaped alias of {@link frontmatterDependsOnOrNull} for consumers whose contract is "a list
 * of prerequisites, empty when none" (parseTask / readDependsOn). The absent-vs-empty distinction
 * is deliberately collapsed HERE and only here; read faces that must keep it (the ABI view-model)
 * call `frontmatterDependsOnOrNull` directly.
 */
export function frontmatterDependsOn(fm: unknown): string[] {
  return frontmatterDependsOnOrNull(fm) ?? [];
}

// ── The depends_on EDGE JUDGE — ONE three-valued verdict, reached by BOTH layers ────────────────
//
// ── THE DEFECT THIS CLOSES (gap-task-check-gates-blind-to-dependency-readiness, 2026-12-14) ──────
// The `depends_on` relation edge was judged by the DISPATCH gate (`plugin/scripts/driver-filters.ts`
// `judgeDeps`, reached by ready-pool-check's `depsReadinessFor`, slot-refill's `depsReadyFor`,
// portfolio-choice's `findUnmetDependency`, meta-driver and it0-split-or-commit's
// `DEP-DONE-IFF-DEPS`) — but NOT by the product judge `task_check` (native store `check()`), which
// therefore said "PASS — eligible to move to ready" for a task the pool simultaneously reported
// `depsReady:false`. Two judges, one state, opposite verdicts. This is the SECOND instance of that
// exact shape (the first was self-touch, probe 2 → `domain/task-self-touch.ts`); the dependency
// dimension was not swept by the same pass (硬规则 5b).
//
// ── WHY IT MOVES TO THE KERNEL (not into `domain/`) ─────────────────────────────────────────────
// `packages/quay-native/src/store.ts` (product judge) may not import `plugin/**` — the import-graph
// ratchet counts that reverse edge at 0 — and `plugin/scripts/driver-filters.ts` (mechanism judge)
// keeps its public surface by re-exporting from here. The kernel is the one location both layers
// may import (a kernel file may import nothing outside `kernel/` except bare specifiers), so the
// rule has exactly ONE body: `driver-filters.judgeDeps === kernel.judgeDeps`, the same function
// object, not a behavioral twin. The sibling `frontmatterDependsOnOrNull` above already moved here
// for the same reachability reason — this section keeps the whole `depends_on` edge (read + judge)
// in one leaf.
//
// ── THE THREE VALUES (gap-superseded-dependency-blocks-dispatch-forever; 硬规则 3b) ────────────
// `superseded` is TERMINAL: a human ruled the prerequisite retired, its successor carries the real
// dependency. Merging it into `done` would disguise "its premise no longer exists" as "its premise
// was completed"; folding it into `blocking` makes the dependent task structurally unfixable (260+
// rounds of `depsReady==false` with no event able to clear it — the unsatisfiable masquerading as
// the not-yet-satisfied). It therefore gets its OWN set, and every consumer can tell the two apart.
//
// The status WORDS are literals here on purpose: `kernel/` may not import `core/types.ts`
// (`TASK_STATUS`) — the kernel boundary rule in `plugin/scripts/import-graph-check.ts` — and a
// second `core` import here would create the very layer edge this file exists to avoid. They are
// the same two words `TASK_STATUS.DONE` / `TASK_STATUS.SUPERSEDED` hold.

/** Single-dependency verdict.
 *  `done`       — landed; the prerequisite is satisfied (the normal path).
 *  `superseded` — retired by a human ruling (terminal). Does NOT block, but is ⛔ not `done`.
 *  `blocking`   — still waiting: todo / ready / needs-human / unreadable (`null`) / any unknown
 *                 token. Fail-closed. */
export type DepVerdict = "done" | "superseded" | "blocking";

/** The distinguishable reading of a whole `depends_on` set. `ready` is the boolean projection for
 *  callers that only need an admission conjunction; "was anything retired?" is visible ONLY on
 *  `supersededDeps` (⛔ never merged into `doneDeps`). `blockingDeps` and `doneDeps` may both be
 *  non-empty; `ready` is decided by `blockingDeps` alone. */
export interface DepsReadiness {
  /** No LIVE unsatisfied prerequisite (`blockingDeps` empty). ⚠️ ready ≠ "all deps done". */
  ready: boolean;
  /** Prerequisites already landed (`done`). */
  doneDeps: string[];
  /** Retired (`superseded`) prerequisites — their own class, ⛔ in neither `doneDeps` nor `blockingDeps`. */
  supersededDeps: string[];
  /** Still blocking (todo / ready / needs-human / unreadable / unknown) — the fail-closed set. */
  blockingDeps: string[];
}

/** Status word → three-valued verdict. THE single source of truth for every dependency edge
 *  judgment (driver-filters' depsSatisfied, ready-pool-check's depsReadinessFor, slot-refill's
 *  depsReadyFor, portfolio-choice's findUnmetDependency, meta-driver, it0-split-or-commit and now
 *  the product `task_check`) — ⛔ never re-spell `=== "done" || === "superseded"` anywhere.
 *  Unreadable/missing (`null` / `undefined`) ⇒ `blocking` (fail-closed: ⛔ never disguised as done
 *  or superseded). `undefined` is a Map `.get()` miss (portfolio-choice's statusById) and means the
 *  same thing as `null`: "could not read". */
export function judgeDepStatus(status: string | null | undefined): DepVerdict {
  if (status === "done") return "done";
  if (status === "superseded") return "superseded";
  return "blocking";
}

/** Whole-set judgment. An empty `depIds` ⇒ `ready:true` with all three sets empty (genuinely no
 *  dependency; ⛔ this is NOT "unreadable" — unreadable is `statusOf` returning null). A repeated
 *  depId is pushed each time it occurs (no silent de-duplication). */
export function judgeDeps(
  depIds: string[],
  statusOf: (depId: string) => string | null,
): DepsReadiness {
  const out: DepsReadiness = { ready: true, doneDeps: [], supersededDeps: [], blockingDeps: [] };
  for (const depId of depIds) {
    switch (judgeDepStatus(statusOf(depId))) {
      case "done":
        out.doneDeps.push(depId);
        break;
      case "superseded":
        out.supersededDeps.push(depId);
        break;
      default:
        out.blockingDeps.push(depId);
        out.ready = false;
    }
  }
  return out;
}

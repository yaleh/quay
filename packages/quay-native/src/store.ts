// quay-native core: task store logic (raw file ops).
// One core implementation, consumed identically by the CLI (bin/quay-native.js)
// and the MCP server (src/mcp-server.ts) — design §6 CLI/MCP symmetry.
//
// Canonical task view-model (quay-native-design.md §2, quay-proposal.md §7.1):
//   id, title, status, labels, parent, children  (+ body markdown)
// status ∈ {todo, ready, done, needs-human, superseded}   (design §3 + superseded terminal)

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import YAML from "yaml";
import { TASK_STATUSES, TASK_STATUS, isTaskStatus, type Task, type TaskStatus } from '../../quay/src/abi.ts';
// gap-unified-frontmatter-parser: the ONE complete frontmatter parser now lives in the product layer
// (packages/quay/src/task-parsing.ts, next to abi.ts — gap-abi-promote-section-parsing-flip-store-
// reverse-import). This store READS through it rather than re-deriving a private YAML.parse —
// parseTask/readDependsOn/store.parse all delegate to the same function, so the schema can never
// drift across the three readers. The write-side serialize()/validateWrittenYaml() keep their own
// YAML.stringify/YAML.parse: serialization correctness is the store's, not the schema's.
import { parseFrontmatterCompletely, frontmatterDependsOnOrNull } from "../../quay/src/task-parsing.ts";
// gap-task-check-gates-blind-to-dependency-readiness (2026-12-14, probe 2's sibling): BOTH product
// gates (`check()`'s author->ready and execute->done) now read the `depends_on` relation edge through
// the SAME kernel judge the promotion gate reads. It used to live only in the mechanism layer
// (`plugin/scripts/driver-filters.ts` `judgeDeps`), which this store may not import — so the edge was
// judged by the dispatch gate and invisible to `task_check`: one task, same day, `task_check` said
// "PASS — eligible to move to ready" while `ready-pool-check --targeted` said `depsReady:false`. The
// kernel is the one leaf both layers may import (the sibling `frontmatterDependsOnOrNull` above is
// the projection of the same edge, and it moved there for the same reachability reason), so
// `driver-filters.judgeDeps === kernel.judgeDeps` — one function object, no second predicate.
import { judgeDeps, type DepsReadiness } from "../../quay/src/kernel/frontmatter.ts";
// routine finding `strip-leading-frontmatter-pair` (semantic-dedup-scan): the leading-frontmatter
// splitter is the SAME anchored regex + the SAME "drop the parsed-off head from the body" helper that
// Core's frontmatter-store-base already exports. This store reached Core by relative path for its
// parser, commit primitive, search index and AC-190 write-face rule, so re-deriving the splitter here
// bought nothing but a second place to fix a frontmatter defect (硬规则 5b) — import it instead.
import { FRONTMATTER_RE, stripLeadingFrontmatter } from "../../quay/src/core/frontmatter-store-base.ts";
// SPEC-store-commit-unification §4: the commit-after-write PRIMITIVE (four-state return, rev-parse
// root, pathspec-limited add+commit) lives in the product layer next to task-parsing.ts. This store
// delegates its add/commit to it and keeps only its own branch-aware ff-to-develop propagation —
// the primitive's "develop" propagate is too coarse for task/ worktree branches (fan-in ff-merge is
// the sole path into develop from a task worktree).
import { commitStoreWrite, resolveCommitActor } from "../../quay/src/core/store-commit.ts";
// gap-task-status-events-abi-writes-and-creation: the v1 task-status EVENT WRITER. This store has
// been the single choke point for every Provider-ABI task write since it was written, but it emitted
// nothing — so `quay task create`, `task edit --status`, MCP `task_write` and the CLI lifecycle verbs
// changed a task's status with no transition record at all (only the driver layer emitted, via
// gap-task-status-events-contract-v1-all-driver-writers). Emitting HERE is what makes the record
// complete for the surfaces a human or an agent session actually acts through.
//   · The kernel writer is importable from this package: `packages/**` → `packages/quay/src/kernel/**`
//     adds no reverse edge (`plugin/scripts/import-graph-check.ts` ratchets `packages/**` → `plugin/**`
//     at 0) and no cycle (the kernel imports only `node:*`), so the Plan's fallback — "emit from the
//     Core write path instead" — is NOT needed. The kernel is the right home: this store must NOT
//     carry a second event-record shape (硬规则 5b).
//   · `edgeKindFor` is the ONE lookup from a (from,to) pair to its declared role — never a guessed
//     role; a pair the table does not declare yields `null`, which the contract allows.
import { appendTaskStatusEvent, edgeKindFor, gitBlobSha, type TaskStatusEventActorKind } from "../../quay/src/domain/task-transition.ts";
// AC-190 + AC-1001 + AC-1075 + AC-1099 write faces: all judgments live in the Core module next to store-commit.ts
// because the PREVIOUS home for such rules — the git `pre-commit` hook (precommit-guard.ts ③) — is
// structurally unreachable for this store: `commitStoreWrite` commits with `--no-verify` by design
// (store-commit.ts:13-15), and 370/400 of the last 400 `tasks/` commits are store-commit-shaped. The
// writer's own path is here, so the rules are enforced here (硬规则 4 推论三: a judgment only the hand
// path can reach proves nothing about the writer path).
import {
  AC1075_SCOPE,
  GOAL_CARRIER_DIR_NAME,
  acInScopeIds,
  goalCarrierHasRecords,
  judgeGoalAcOnCreate,
  writeFaceRejectionOnCreate,
} from "../../quay/src/goal-ac-write-face.ts";
// The ONE heading-stripped search index (the native store's former private
// `stripHeadingsForSearch`). gap-stripheadings-quadruple-duplication-cli-task-
// list-client-filter collapsed the four independent copies into the product-
// layer leaf next to abi.ts/task-parsing.ts, imported here the same way — the
// store is the authoritative SEARCH BACKEND but not the definition home (Core
// cannot depend on quay-native; quay-native already depends on Core).
import { stripHeadings } from "../../quay/src/search-index.ts";
// The single regex-literal escaper (a kernel leaf) and the single four-artifact JUDGE now both live
// in the kernel: `escapeRegExp` moved into packages/quay/src/kernel/task-shape-artifacts.ts along
// with the heading/section matching that needs it, so this store no longer imports the escaper
// directly. plugin/scripts/ready-pool-check.ts reaches the same kernel leaf through
// `plugin/scripts/regex-escape.ts`; the agreement is structural, not a byte-identical copy.
// gap-shape-section-tables-dual-copy-no-single-source: the shape section-heading lists (which
// headings count as proposal/plan/ac/dod per shape) live in ONE place — packages/quay/src/kernel/
// shape-sections.ts — imported by BOTH this store (product judge) and ready-pool-check.ts
// (methodology judge). They live in the KERNEL, not in plugin/scripts/: this store is the product
// judge, and a `packages/**` → `plugin/**` import reverses the layer direction (it was such an edge
// before tasks/gap-arch-reverse-edges-zero; it resolved only because esbuild inlined the plugin file
// into the self-contained dist bundle).
// ⛔ The OLD reason recorded here — "they live in plugin/scripts/ because quay-init lays the
// mechanism layer but NOT the packages/ source tree into consumers" — is now FALSE for this
// direction and was replaced by the kernel-side argument: the mechanism side reaches them through
// plugin/scripts/shape-sections.ts, a re-export of this kernel file, which build-plugin-dist's
// `coreSrcAliasPlugin` re-points onto the real Core source tree and INLINES into
// `dist/ready-pool-check.js`. A consumer therefore still needs no packages/ tree for the tools it
// runs, and this store no longer reverse-imports the mechanism layer.
import { SHAPE_SECTIONS } from "../../quay/src/kernel/shape-sections.ts";
// gap-ready-check-duplicated-algorithm-store-vs-ready-pool-check: the four-artifact JUDGMENT (scan
// each shape's registered headings, floor each section at MIN_SECTION_CHARS) used to be written
// twice — here (`artifactSections`) and in plugin/scripts/ready-pool-check.ts (`artifactsComplete`).
// They now call ONE kernel implementation, which BOTH layers may import (this store is the product
// judge and may not import the mechanism layer; the kernel is the shared legal home — see that
// file's header for the full reachability argument). `detectShape`/`sectionAfterHeading` are also
// re-exported below so existing store consumers keep the same import surface.
import {
  artifactsComplete,
  artifactSections,
  detectShape,
  sectionAfterHeading,
  type TaskShape,
} from "../../quay/src/kernel/task-shape-artifacts.ts";
// probe 2 (2026-12-12): the self-touch judge is the SAME shared domain leaf `ready-pool-check.ts`
// uses. Before this import the product `task_check` returned `ok:true` for a body the promotion gate
// intercepted with `self-touch-missing-c8` — the two judges read different code. The leaf is a
// domain module both layers may import (domain-layer.test.mjs P2); no packages/ → plugin/ edge.
import {
  isNonDispatchableLabels,
  selfTouchCheck,
  selfTouchFailure,
} from "../../quay/src/domain/task-self-touch.ts";
// 读面权威（人 2026-12-15 裁定 C=(a)：merge-target ref 是 task store 的权威载体）——
// gap-task-store-read-authority-develop-ref。这一条 import 把「status 从哪个载体读」从本文件里
// 的隐式假设（盘上工作树）变成一处显式的、可取的读数：
//   · 唯一读取器 = ../../quay/src/kernel/task-read-authority.ts（本 store 与 goal-driver 的
//     `readTaskFacts` 共用它；kernel 只 import node:*，所以两层都能 import，无反向边）。
//   · ⛔ 只改【读】面。写面（`write`/`check`/`appendNote` 的回读、任一 status 翻转）仍走读盘——
//     见本文件 `readDisk()` 上方的说明。
import {
  readTaskFileAtRef,
  readTaskFilesAtRef,
  resolveReadAuthority,
  type ReadAuthority,
  type TaskRefReading,
} from "../../quay/src/kernel/task-read-authority.ts";

export const VALID_STATUSES: readonly string[] = TASK_STATUSES;

/**
 * 「这个 status 是哪个载体给的」——读面必须能回答，否则「已 done」与「仍 ready」两个读面各自
 * 自称权威（硬规则 3b：缺一个「这是哪个 ref 的读数」的取值）。
 *
 *    readFrom: "merge-target:<ref>"     ref 上读到该任务文件，status 取自它
 *    readFrom: "absent-on-merge-target" 盘上有、ref 上没有（新立案尚未传播）——⛔ 不猜 todo/ready
 *    readFrom: "not-evaluated"          ref 不可解析 / 读失败 / ref 上的 status 读不懂——带 reason
 *
 * 工作区**没有声明** merge target 时（非 git 目录、或配置里没有 `loop.merge_target`/
 * `loop.fork_baseline`），读面保持今日行为：status 取自工作树，且**不带**任何 readFrom 字段
 * （逐字不变——「没有声明权威载体」由「没有这个字段」承载，不是伪装成 merge-target 读数）。
 * 三个取值互不同形：`absent-on-merge-target` ⛔ 与「ref 上没有这个任务所以随便给个状态」同形，
 * `not-evaluated` ⛔ 与「查过、值就是盘上那个」同形。
 */
export interface ReadProvenance {
  readFrom: string;
  readFromRef: { ref: string | null; sha: string | null; reason: string | null };
}

/** 读面的任务视图：`status` 可以是 null —— 那是「权威载体上没有/读不到这个值」，
 *  ⛔ 不是 todo（硬规则 6：缺值 = 未查）。 */
export type TaskRead = Omit<Task, "status"> & {
  status: TaskStatus | null;
  updatedAt?: number;
  readFrom?: string;
  readFromRef?: ReadProvenance["readFromRef"];
};

/**
 * SHAPE_REGISTRY (AC1, single source of truth): the one place the task-shape →
 * required-artifact mapping lives, shared by the `check()` gate and the tests.
 * This replaces the old one-size-fits-all literal checks (`has("Proposal")`,
 * `has("Plan")`, ...) that encoded a retired task shape:
 *
 *   - ADR-022 (2026-08-03) replaced `## Plan` with `## Contract` for quay's
 *     fast-mode tasks → the `contract` shape fills the plan-slot with
 *     `## Contract` and additionally requires all six Contract keys
 *     (measure/band/invariant/invoke/control/resume) — STRICTER than a prose
 *     Plan section, not looser (the task's Chosen-mechanism constraint 2).
 *   - meta-cc's DIR template uses `## Finding` in place of `## Proposal` →
 *     the `finding` shape fills the proposal-slot with `## Finding`. A
 *     Finding task has NO `## Plan` by construction (ADR-001), so the
 *     finding shape's required-section set OMITS `plan` entirely — it is not
 *     a Plan-less shape that lazily skips the check, but a shape whose own
 *     complete contract (Finding / AC / DoD) simply has no plan dimension.
 *   - The classic milestone template is the `plan` shape (unchanged).
 *
 * Every shape's contract is complete on its own dimension; the gate dispatches
 * by shape rather than waiving checks (invariant 分派 ≠ 豁免).
 */

// gap-shape-section-tables-dual-copy-no-single-source: the section-heading lists (proposal/plan/
// ac/dod per shape) and the suffixed/draft heading variants previously lived HERE and were
// hand-copied into ready-pool-check.ts (drifted twice). They now live in ONE place —
// plugin/scripts/shape-sections.ts (imported at the top of this file) — and this registry DERIVES
// its `sections` from it. `planKeys` (the contract shape's extra artifact keys) stay here: they are
// not part of the AC/DoD heading-list drift and only the store consumes them. Adding a heading
// variant to shape-sections.ts is seen by BOTH this store (check()) and ready-pool-check.ts
// (artifactsComplete()) at once.
export const SHAPE_REGISTRY = {
  contract: {
    planKeys: ["measure", "band", "invariant", "invoke", "control", "resume"],
    // `## 人的裁定` is the directive-variant proposal-slot (DIR-123-aarch64,
    // gap-cli-quay-init-collides): a directive task carries the human ruling as proposal, the
    // implementation contract in `## Contract`.
    sections: SHAPE_SECTIONS.contract,
  },
  finding: {
    planKeys: [],
    sections: SHAPE_SECTIONS.finding,
  },
  plan: {
    planKeys: [],
    sections: SHAPE_SECTIONS.plan,
  },
  // proposal shape (2026-08-11, DIR-127 + gap-mcp-server-test-deadlocks): a task whose own complete
  // contract is Proposal / AC / DoD with NO plan dimension — symmetric with `finding` (which uses
  // `## Finding` as its proposal-slot), but the proposal-slot is the literal `## Proposal`.
  proposal: {
    planKeys: [],
    sections: SHAPE_SECTIONS.proposal,
  },
} as const;

// TaskShape / detectShape / sectionAfterHeading now live in the ONE kernel judge
// (packages/quay/src/kernel/task-shape-artifacts.ts, imported at the top of this file) and are
// re-exported here so existing store consumers keep the same import surface. `escapeRegExp` (the
// kernel leaf) is still what escapes a heading before it is interpolated into a regex, so a
// registered heading like `AC (draft)` is matched LITERALLY rather than read as a capture group —
// the same function ready-pool-check.ts uses, so the single-judge contract is structural, not a
// mirrored copy. The whole-line EXACT (`\b`-free) heading rule and the QN-005 depth-aware section
// boundary both moved into that module with the judge they belong to.
export type { TaskShape };
export { detectShape, sectionAfterHeading };

/**
 * Contract shape (AC4): verify the `## Contract` section carries ALL six
 * mandatory keys (measure/band/invariant/invoke/control/resume) — the format
 * `task-contract-check.ts` consumes. Returns a per-key boolean
 * map. Only meaningful when `detectShape(body) === "contract"`.
 */
export function contractKeysPresent(body: string): Record<string, boolean> {
  const section = sectionAfterHeading(body, ["Contract"]);
  const present: Record<string, boolean> = {};
  for (const k of SHAPE_REGISTRY.contract.planKeys) {
    present[k] = new RegExp(`^[ \\t]*${k}\\b`, "m").test(section);
  }
  return present;
}

/**
 * DIR-047: validate a `default_task_status` value from config.
 * Returns the value unchanged when valid; throws a clear error when illegal.
 * This is the single-source validator for the config key — call it at config
 * load time so callers (CLI, MCP server) fail closed before any task is created.
 *
 * @param {string} value the raw value from .quay/config.yml
 * @returns {string} the value, confirmed valid
 * @throws {Error} when value is not in VALID_STATUSES
 */
export function resolveDefaultStatus(value: string): string {
  if (!VALID_STATUSES.includes(value)) {
    throw new Error(
      `invalid default_task_status "${value}" — must be one of ${VALID_STATUSES.join(", ")}`
    );
  }
  return value;
}

// gap-serve-search-timeout-all-body-fetch: the heading-stripped search index
// (`stripHeadings`, imported above) used by `matchesListFilter`. The former
// private `stripHeadingsForSearch` body lived here — byte-for-byte the same
// semantics as Core's serve-render.stripHeadings — and is now the ONE shared
// definition in ../../quay/src/search-index.ts; gap-stripheadings-quadruple-
// duplication-cli-task-list-client-filter removed the four independent copies
// so a future heading/fence fix can no longer reach one search surface and
// miss another.

/**
 * QN-015: thrown by `write()` when a caller supplies `expectedStatus` and the
 * task's actual current status (read inside the same lock acquisition used
 * for the read-modify-write) does not match — a distinguishable class (not a
 * generic `Error`) so callers can `catch (err) { if (err instanceof
 * ConflictError) ... }` to detect a lost-update race specifically, rather
 * than parsing an error message string.
 */
export class ConflictError extends Error {
  id: string;
  expectedStatus: string | null | undefined;
  actualStatus: string | null;
  constructor(id: string, expectedStatus: string | null | undefined, actualStatus: string | null) {
    super(
      `CAS conflict on ${id}: expected status "${expectedStatus}" but ` +
        `actual current status is "${actualStatus}" — another writer changed ` +
        `it first; refusing to overwrite (write() aborted, nothing written to disk)`
    );
    this.name = "ConflictError";
    this.id = id;
    this.expectedStatus = expectedStatus;
    this.actualStatus = actualStatus;
  }
}

/**
 * gap-quay-native-task-create-duplicate-id-prepends-frontmatter: thrown by
 * `write()` when the caller opted into CREATE semantics (`{ create: true }`)
 * and the target file ALREADY EXISTS.
 *
 * Why a dedicated class and not a generic Error: the create path's whole job is
 * to refuse, and a caller must be able to branch on "this id is taken" without
 * parsing a message string — the same reasoning ConflictError documents above.
 *
 * Why the store and not the CLI: `task create` has two front doors (the native
 * CLI's `task create` and Core's `quay task create`, which reaches this store
 * through the Provider ABI's `task_write`). The existence check belongs at the
 * single write chokepoint so the guard is race-free (it runs inside the same
 * `withLocks()` acquisition as the read-modify-write) rather than a TOCTOU
 * pre-check each front door would have to re-implement.
 *
 * The defect it closes: before this guard, `create` on an existing id fell
 * through to `write()`'s ordinary read-modify-write and silently MERGED the
 * caller's patch into the existing task — exit code 0, no stderr — so a settled
 * `done` task was re-statused to the caller's `todo` and (when the caller also
 * passed a body) the original document survived only as duplicated text below a
 * second `---` block. Failure and success were the same shape (exit 0, a
 * well-formed file), which is why it went unnoticed.
 */
export class AlreadyExistsError extends Error {
  id: string;
  constructor(id: string) {
    super(
      `task "${id}" already exists — refusing to create it (nothing written to disk; ` +
        `use \`task edit\` / task_write to modify an existing task)`
    );
    this.name = "AlreadyExistsError";
    this.id = id;
  }
}

// ── PARK DURABILITY: a whole-task write may not carry a task OUT of `needs-human` ───────────────
//
// gap-needs-human-park-overwritten-by-inflight-worker (measured 2026-11-06 on this host).
//
// THE DEFECT. A task was parked (`ready → needs-human`) while a worker was in flight on it. Three
// times in ~15 minutes the park was reverted — the commit diff was exactly ONE frontmatter line,
// `-status: needs-human` / `+status: todo` — and the promotion driver then saw `todo` and promoted it
// straight back to `ready`. The writer was the in-flight worker's own `task_write`: it carried the
// WHOLE task it had read earlier (body + the status it saw then), so `frontmatter.status = status`
// below silently reinstated a status the worker does not own. The park is only as durable as the last
// in-flight worker's read — and a reverted park burns a full suite (~20 min / 60+ cores here).
//
// WHY IT IS THE STORE'S JOB, not a worker-side convention. `store.write()` is the single write face
// every front door funnels through (CLI, native MCP, Core MCP passthrough), it is the only place that
// sees the ON-DISK status and the incoming patch inside the same lock, and the worker is an LLM that
// cannot be relied on to declare "I am a stale writer". A guard the caller must opt into would be
// absent exactly when the defect fires.
//
// WHAT COUNTS AS "A STATUS THE WRITER DOES NOT OWN". `needs-human` is the escalate state
// (`packages/quay/src/domain/task-transition.ts`'s `LIFECYCLE_EDGES`: `todo|ready → needs-human`,
// kind `escalate`, actor `needs-human-writer`) — i.e. the state is reached by an escalation to a
// human, never by a content write. A patch that supplies OTHER fields (body/title/labels/parent/
// children/extra/depends_on/goal_ac) is a whole-task replacement: the shape an agent or a fan-in
// writes from a snapshot it read earlier. That patch must not also move the task out of the park.
//
// THE TWO DELIBERATE EXITS (a fix that blocks them is not a fix — AC2's negative control):
//   · a STATUS-ONLY write (`quay task edit <id> --status ready`, the human/manager unpark) — the
//     caller is asking for exactly one thing, the status, so it is a decision, not a stale replay;
//   · ANY write that supplies `expectedStatus` — the caller CAS-asserted the status it read
//     (`needs-human`), which is the strongest available statement that the move is intentional
//     (this is also the path `runCompleteOutOfBand` uses for `needs-human → done`).
// Everything else keeps the on-disk park and writes the rest of the patch — the content half (the
// worker's AC tick) still lands, and the dropped status is reported on stderr rather than applied
// silently (硬规则 3b: an unobservable substitution is indistinguishable from a clean write).
//
// SCOPE: `needs-human` only. It is the one state this defect was measured on and the one the edge
// table declares as escalation-only; widening it to every status would change the meaning of
// ordinary `task edit --status X --body Y` callers, which is a different decision than this one.

/** The status whose park a whole-task write may not silently revert. */
export const PARK_GUARD_STATUS = TASK_STATUS.NEEDS_HUMAN;

/** Three-state verdict of the park guard (硬规则 3b — "not a park" and "a deliberate exit" are
 *  DIFFERENT answers; collapsing them into a boolean would make an unreadable/non-park input look
 *  like a checked-and-allowed one). */
export type ParkGuardVerdict =
  | { verdict: "no-status" }
  | { verdict: "not-parked"; diskStatus: string | null }
  | { verdict: "deliberate"; because: "status-only" | "cas" }
  | { verdict: "preserve"; from: string; requested: string };

/**
 * Decide whether a write must PRESERVE the on-disk `needs-human` park instead of applying the
 * caller's `status`. Pure — the write face supplies what it read inside the lock.
 *
 * @param diskStatus      the status currently on disk (`null` for a creation)
 * @param requestedStatus the `status` in the patch, or `undefined` when the patch omits it
 * @param expectedStatus  the caller's CAS guard, or `undefined`
 * @param contentWrite    whether the SAME patch carries a non-status field (whole-task replacement)
 */
export function parkGuardVerdict(args: {
  diskStatus: string | null;
  requestedStatus: string | undefined;
  expectedStatus: string | undefined;
  contentWrite: boolean;
}): ParkGuardVerdict {
  const { diskStatus, requestedStatus, expectedStatus, contentWrite } = args;
  if (requestedStatus === undefined) return { verdict: "no-status" };
  if (diskStatus !== PARK_GUARD_STATUS) return { verdict: "not-parked", diskStatus };
  if (expectedStatus !== undefined) return { verdict: "deliberate", because: "cas" };
  if (!contentWrite) return { verdict: "deliberate", because: "status-only" };
  // Re-asserting the same status is not a move out of the park — nothing to protect.
  if (requestedStatus === PARK_GUARD_STATUS) return { verdict: "not-parked", diskStatus };
  return { verdict: "preserve", from: diskStatus, requested: requestedStatus };
}

// `FRONTMATTER_RE` and `stripLeadingFrontmatter` are NOT defined here: both were byte-identical
// copies of Core's `frontmatter-store-base` (routine finding `strip-leading-frontmatter-pair`,
// semantic-dedup-scan). This store already reaches Core by relative path for its parser
// (`parseFrontmatterCompletely`), commit primitive (`commitStoreWrite`) and search index — the
// frontmatter splitter is the same kind of leaf, so it is imported rather than re-derived.

/**
 * M89 (exp5-DEFECT-YAML-FRONTMATTER-COLON-CRASH): post-write YAML validation.
 *
 * After writing any task file, re-parse the YAML frontmatter block to confirm
 * the serialized content is valid YAML. If parsing fails, throw a descriptive
 * error so the caller knows immediately — before the corrupted file can crash
 * task_list for every other task in the store.
 *
 * gap-task-write-accepts-a-title-that-breaks-its-own-frontmatter: when the
 * intended frontmatter is supplied, ALSO verify every STRING scalar round-trips
 * byte-identically (`parsed[key] === intended[key]`). This is the fail-closed
 * "reject" path the task mandates for any value that genuinely cannot be
 * safely serialized: the write side auto-quotes via `YAML.stringify` (see
 * serialize()); if a value ever slips through that still does NOT read back
 * byte-identical (or silently truncates — the 2026-08-03 defect), the write is
 * rejected and rolled back HERE, at write time, rather than surfacing hours
 * later at render time. Non-string values (labels/children arrays, extra
 * objects, null parent) are structural and not subject to scalar quoting, so
 * they are not compared here.
 *
 * Root cause of the original defect: a task file manually (or otherwise) written with
 * an unquoted YAML value containing `: ` (colon-space) — e.g.
 *   dirStatus: mechanism-landed; routines: run (...)
 * — causes YAML.parse() to throw "Nested mappings are not allowed", which
 * propagates from list()'s per-task get() call and crashes the ENTIRE list.
 *
 * Note: YAML.stringify() already quotes string values containing `: ` when
 * called from serialize(), so correctly-routed writes produce valid YAML. This
 * gate is a belt-and-suspenders catch for any path that might produce invalid
 * YAML (e.g. direct fs.writeFileSync calls in helpers like removeChildRef /
 * addChildRef that do NOT go through serialize(), or future code additions).
 *
 * @param {string} filePath - the path of the file just written
 * @param {string} id - the task id (for the error message)
 * @param {Record<string, unknown>} [frontmatter] - the intended frontmatter the
 *   caller asked to serialize; when provided, every string scalar it declares
 *   must round-trip byte-identically or the write is rejected.
 * @throws {Error} if the written file's YAML frontmatter fails to parse, or a
 *   string scalar does not round-trip byte-identically
 */
function validateWrittenYaml(filePath: string, id: string, frontmatter?: Record<string, unknown>): void {
  let written: string;
  try {
    written = fs.readFileSync(filePath, "utf8");
  } catch (readErr) {
    throw new Error(
      `post-write YAML validation failed for task "${id}": ` +
        `could not read back the written file — ${(readErr as Error).message}`
    );
  }
  const m = FRONTMATTER_RE.exec(written);
  if (!m) {
    throw new Error(
      `post-write YAML validation failed for task "${id}": ` +
        `written file has no valid YAML frontmatter block`
    );
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = (YAML.parse(m[1]) ?? {}) as Record<string, unknown>;
  } catch (yamlErr) {
    throw new Error(
      `post-write YAML validation failed for task "${id}": ` +
        `the written frontmatter is not valid YAML — ${(yamlErr as Error).message}. ` +
        `Hint: string values containing ": " must be quoted. ` +
        `The file has NOT been left in a corrupted state — this write was rejected.`
    );
  }
  if (frontmatter) {
    for (const [key, intended] of Object.entries(frontmatter)) {
      if (typeof intended !== "string") continue; // non-string scalars are not subject to scalar quoting
      const actual = parsed[key];
      if (actual !== intended) {
        throw new Error(
          `post-write YAML validation failed for task "${id}": ` +
            `string scalar "${key}" did not round-trip byte-identically — ` +
            `wrote ${JSON.stringify(intended)} but read back ${JSON.stringify(actual)}. ` +
            `The value could not be safely serialized; the write was rejected and rolled back.`
        );
      }
    }
  }
}

/**
 * @param {string} tasksDir absolute path to the tasks directory
 * @param {{ defaultStatus?: string }} [opts] optional configuration
 *   opts.defaultStatus — the per-provider `default_task_status` from
 *   .quay/config.yml; applied when creating a NEW task with no explicit status.
 *   Must be a validated value (call resolveDefaultStatus() before passing here).
 *   Omit or pass undefined to preserve the original "todo" fallback (ADR-004:
 *   single-source — this is the ONE place the creation default is resolved).
 */
export function createStore(tasksDir: string, opts?: { defaultStatus?: string }) {
  const storeDefaultStatus = opts?.defaultStatus ?? TASK_STATUS.TODO;
  fs.mkdirSync(tasksDir, { recursive: true });

  // M26-adversarial-eval finding ADV-004 (highest-severity real finding of
  // this audit): filePathFor()/lockPathFor() previously did `path.join(
  // tasksDir, id + ".md")` with NO validation of `id` at all. `path.join`
  // does not sandbox against ".." segments -- an id like
  // "../../../../tmp/somewhere/pwned" resolves to an absolute path OUTSIDE
  // tasksDir entirely. Confirmed exploitable end-to-end via BOTH `quay-native
  // task create <id>` (CLI) and the MCP task_write tool (protocol-level, no
  // CLI needed) during this audit -- both wrote an arbitrary .md file to a
  // path chosen entirely by the (possibly untrusted, e.g. a task title/id
  // proposed by an LLM-driven caller) `id` argument, with no error and no
  // indication anything unusual happened. This is a real arbitrary-file-write
  // vulnerability, not a theoretical one. Fixed by validating `id` at this
  // single chokepoint (every read/write/lock path in this module funnels
  // through filePathFor/lockPathFor) BEFORE building the path: reject any id
  // containing a path separator (forward or back slash) or a literal ".."
  // segment, and confirm (defense in depth) the resolved path's directory is
  // still exactly tasksDir. A rejected id throws a clear, named error --
  // callers (CLI/MCP) already have top-level catch-and-report handling (see
  // bin/quay-native.js's main().catch and mcp-server.js's per-tool
  // try/catch), so this degrades safely (clear error, no crash, no file
  // written) rather than needing new plumbing.
  function assertSafeId(id) {
    if (typeof id !== "string" || id.length === 0) {
      throw new Error(`invalid task id: must be a non-empty string (got ${JSON.stringify(id)})`);
    }
    if (id.includes("/") || id.includes("\\") || id.includes("\0")) {
      throw new Error(
        `invalid task id "${id}": must not contain a path separator or null byte (path-traversal guard, ADV-004)`
      );
    }
    if (id === "." || id === "..") {
      throw new Error(`invalid task id "${id}": must not be "." or ".." (path-traversal guard, ADV-004)`);
    }
    const resolved = path.resolve(tasksDir, `${id}.md`);
    if (path.dirname(resolved) !== path.resolve(tasksDir)) {
      // Defense in depth -- should be unreachable given the checks above,
      // but fail closed rather than silently writing outside tasksDir if
      // some future id shape this function didn't anticipate slips through.
      throw new Error(`invalid task id "${id}": resolves outside the task store (path-traversal guard, ADV-004)`);
    }
    return id;
  }

  function filePathFor(id) {
    assertSafeId(id);
    return path.join(tasksDir, `${id}.md`);
  }

  function lockPathFor(id) {
    assertSafeId(id);
    return path.join(tasksDir, `${id}.md.lock`);
  }

  const STALE_LOCK_MS = 5000;
  const LOCK_RETRY_MS = 20;
  const LOCK_TIMEOUT_MS = 3000;

  /**
   * Acquire an advisory exclusive lock for `id` (design §6: "shared locking
   * ... symmetry of interface must not become asymmetry of data integrity").
   * Uses exclusive-create (`wx`) as the atomic primitive; retries with
   * backoff; reclaims a stale lock (holder crashed) after STALE_LOCK_MS.
   */
  function acquireLock(id) {
    const lockPath = lockPathFor(id);
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    for (;;) {
      try {
        const fd = fs.openSync(lockPath, "wx");
        fs.writeSync(fd, String(process.pid));
        fs.closeSync(fd);
        return lockPath;
      } catch (err) {
        if (err.code !== "EEXIST") throw err;
        // Check staleness: if the lock is older than STALE_LOCK_MS, reclaim it.
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
            fs.rmSync(lockPath, { force: true });
            continue; // retry acquisition immediately
          }
        } catch {
          // lock disappeared between EEXIST and stat — retry
          continue;
        }
        if (Date.now() > deadline) {
          throw new Error(`timed out acquiring lock for ${id} (held by another writer)`);
        }
        // Busy-wait with backoff (v0: simplest correct mechanism, no external
        // lock service — see QN-006 proposal).
        const until = Date.now() + LOCK_RETRY_MS;
        while (Date.now() < until) {
          /* spin */
        }
      }
    }
  }

  function releaseLock(lockPath) {
    fs.rmSync(lockPath, { force: true });
  }

  /** Run `fn` (a read-modify-write) holding the lock for `id`. */
  function withLock(id, fn) {
    const lockPath = acquireLock(id);
    try {
      return fn();
    } finally {
      releaseLock(lockPath);
    }
  }

  // M35: writing a task's `parent` field touches multiple files (the child
  // itself, plus its old and new parent(s)) -- withLock() alone (single id)
  // is not enough. Deadlock-safety strategy: always acquire every lock this
  // operation needs in one fixed, GLOBAL total order (ids sorted
  // lexicographically) BEFORE running the read-modify-write body, and
  // release in reverse order. Two concurrent multi-file writers that
  // reference the same set of ids (in any order the CALLER supplied them)
  // therefore always attempt to acquire those same locks in the SAME
  // sequence -- the classic "lock ordering" deadlock-avoidance discipline
  // (never let two lock-holders wait on each other in opposite order).
  // Re-entrant/duplicate ids (e.g. old parent === new parent) are
  // de-duplicated first so the same lock is never acquired twice by one
  // call (acquireLock is not re-entrant; a duplicate would either deadlock
  // against itself or double-release).
  function withLocks(ids, fn) {
    const sorted = [...new Set(ids)].sort();
    const lockPaths = [];
    try {
      for (const id of sorted) {
        lockPaths.push(acquireLock(id));
      }
      return fn();
    } finally {
      for (const lockPath of lockPaths.reverse()) {
        releaseLock(lockPath);
      }
    }
  }

  function listIds() {
    return fs
      .readdirSync(tasksDir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .sort();
  }

  function readRaw(id) {
    const p = filePathFor(id);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, "utf8");
  }

  function parse(raw) {
    const m = FRONTMATTER_RE.exec(raw);
    if (!m) {
      throw new Error("malformed task file: missing YAML frontmatter block");
    }
    // gap-unified-frontmatter-parser: delegate to the single complete frontmatter parser (shared with
    // task-schema.ts's parseTask/readDependsOn) — full YAML.parse semantics, one schema source.
    const frontmatter = parseFrontmatterCompletely(m[1]);
    const body = m[2] ?? "";
    return { frontmatter, body };
  }

  /**
   * Serialize a task's frontmatter + body to the on-disk `.md` format.
   *
   * gap-task-write-accepts-a-title-that-breaks-its-own-frontmatter: the WRITE
   * side is responsible for serialization correctness — never the content
   * author. The entire frontmatter object (title and every other string
   * scalar: status, parent, ...) is routed through the YAML library's own
   * `YAML.stringify`, which quotes/escapes any value that would otherwise be
   * misparsed — a space+`#` starts a comment (title truncates), `: ` starts a
   * nested mapping (parse throws), and values that would coerce to a number /
   * boolean / null are quoted to stay strings. We deliberately do NOT hand-roll
   * quoting rules: a hand-written rule table is exactly the class of defect
   * that produced the 2026-08-03 board outage (a title written unquoted
   * truncated at the first ` #`, the file stopped parsing, and the board 500'd
   * hours later at render time).
   *
   * Byte-compat is preserved where safe: a string value that needs NO quoting
   * is emitted exactly as before (`title: plain title` stays plain); the
   * serializer only adds quotes/escapes when the value would otherwise be
   * unsafe. `validateWrittenYaml` below is the belt-and-suspenders backstop:
   * after every write it re-parses the file and fails closed (rollback) on any
   * string scalar that does not round-trip byte-identically.
   */
  /**
   * gap-task-write-duplicates-frontmatter: strip a LEADING `---…---` frontmatter
   * block from a body before it is concatenated after the freshly-serialized
   * frontmatter. A caller that passes the entire previous file content (or a
   * copy of its own frontmatter) as `body` used to make serialize() emit
   * `---\n<new fm>\n---\n---\n<old fm>\n---\n…` — two frontmatter blocks, two
   * `^id:` / `^status:` lines, two contradictory statuses for a grep-based
   * board. This is the mirror of parse(): parse() splits one leading block off,
   * serialize() must therefore never leave one inside the body it re-joins.
   *
   * The implementation is Core's (imported above) — this store used to carry a
   * byte-identical private copy.
   */
  function serialize(frontmatter, body) {
    const fm = YAML.stringify(frontmatter).trimEnd();
    return `---\n${fm}\n---\n${stripLeadingFrontmatter(body)}`;
  }

  // gap-task-list-route-is-linear-in-task-count: mtime-keyed parse cache.
  // The task-list route calls get() once per task on EVERY request — on the
  // host measured 2026-08-03, 619 task files cost ~640ms of readFileSync +
  // YAML.parse (YAML.parse dominates: ~650ms of ~730ms in isolation; pure
  // readFileSync of all 5.7MB is only ~85ms). Caching the parsed
  // frontmatter/body keyed by (mtimeMs, size) turns repeated requests into
  // O(stats) — a few ms — instead of O(read+parse). The live-read contract
  // in CLAUDE.md is preserved because every get() re-stats the file and
  // re-reads/re-parses the moment mtime OR size changes: a NEW task file is
  // not in the cache at all, and an EDITED task's mtime/size differs from the
  // cached key → cache miss → fresh read. The cache is deliberately NEVER
  // warmed in the background (the task forbids background preheating — that
  // would turn "what's on the board right now" into a new question), and it
  // is unbounded (a per-process cache of small frontmatter strings is a few
  // hundred KB at this store's scale; G5 — no eviction machinery until the
  // store actually needs it).
  const parsedCache = new Map<string, { mtimeMs: number; size: number; frontmatter: Record<string, unknown>; body: string }>();

  // gap-native-store-title-roundtrip-nondeterministic-failures: drop the
  // parse cache for `id` after ANY in-process write to that task's file.
  //
  // The cache key is (mtimeMs, size) — a heuristic, not a content identity.
  // It does NOT change when a task file is rewritten with the SAME byte size
  // within the same mtime resolution (e.g. `title: aaa` → `title: bbb`: same
  // frontmatter length, writes a millisecond apart → identical key). Without
  // this invalidation, a get() after such a write would hit the stale entry
  // and return the PREVIOUS title's parse — a read-after-write staleness that
  // surfaced non-deterministically in store.test.mjs AC4's charset derivation
  // (which round-trips ~135 candidate titles through the same id `RT` in a
  // tight loop; the colliding key served a random earlier candidate).
  //
  // Every file write in this module MUST invalidate the ids it touched so the
  // next get() re-reads fresh. The cache remains a win for the common
  // unchanged-file case (repeated get() on an unmodified task still hits); it
  // only becomes correct-by-construction for the read-after-write case.
  //
  // gap-task-store-parse-cost-0-8s-compounds-suite-slowdown: invalidate the
  // persistent layer too (below), so a write is never served from a previous
  // process's parse of the same file.
  function invalidateCache(id: string): void {
    parsedCache.delete(id);
    persistentCache.delete(id);
    persistentCacheDirty = true;
  }

  // Persistent parse cache (gap-task-store-parse-cost-0-8s-compounds-suite-slowdown,
  // AC1/AC2/AC3). The in-process parsedCache above is per-process: a fresh CLI
  // invocation is a fresh Node process, so `task list` paid the FULL cold
  // read+YAML-parse of the store on every call (~686ms for 1110 files, measured
  // 2026-08-13). This persistent layer makes the parse result SURVIVE across
  // processes: a small JSON file next to the store holds each task's
  // YAML-parsed frontmatter keyed by (mtimeMs, size), so a later process
  // validates every file with a cheap statSync (~10ms for the whole store) and
  // only readFileSync+YAML.parses the files that actually changed.
  //
  // WHAT IS CACHED: frontmatter ONLY, never the body. The profile that chose
  // this mechanism: of the ~686ms cold store.list() for 1110 files, YAML.parse
  // is ~395ms (the dominant cost) and readFileSync is ~142ms. `task list` must
  // return the body anyway, so bodies are re-read from disk (fresh, never
  // stale); the cache eliminates the YAML.parse. A full frontmatter+body cache
  // was measured and REJECTED: a 10.9MB JSON cache took ~200ms to load — SLOWER
  // than reading the 1110 raw files (~140ms) — so caching bodies is
  // net-negative at this store's scale.
  //
  // CORRECTNESS (AC2/AC3): the (mtimeMs, size) key is the same heuristic the
  // in-process cache already uses — an added file is absent from the cache, an
  // edited file's mtime/size differs → cache miss → fresh parse, and a deleted
  // file fails statSync → never served. A corrupt/missing cache file degrades
  // to a cold parse (ensurePersistentCacheLoaded catches everything; the cache
  // is an optimization, never a correctness input). The pathological
  // same-size-same-mtime rewrite is the SAME accepted heuristic limitation the
  // in-process cache already documents.
  const PERSISTENT_CACHE_VERSION = 1;
  const PERSISTENT_CACHE_FILENAME = ".quay-parse-cache.json";
  const persistentCachePath = path.join(tasksDir, PERSISTENT_CACHE_FILENAME);
  const persistentCache = new Map<string, { mtimeMs: number; size: number; frontmatter: Record<string, unknown> }>();
  let persistentCacheLoaded = false;
  let persistentCacheDirty = false;

  /** Read the on-disk cache into `persistentCache` (merge: an entry already
   *  present — e.g. added by this process's own write() cold parse — keeps the
   *  fresh in-memory value; a stale disk entry is harmless because the walk
   *  re-parses on any (mtimeMs, size) mismatch). Lazy: only the batch surfaces
   *  (list / listWithMalformed) call this, so a standalone `task get <id>` never
   *  pays the load (the task's own note: "task get 0.18s 是定向读取不付税"). */
  function ensurePersistentCacheLoaded(): void {
    if (persistentCacheLoaded) return;
    persistentCacheLoaded = true;
    let raw: string;
    try {
      raw = fs.readFileSync(persistentCachePath, "utf8");
    } catch {
      return; // absent or unreadable → start empty; the next dirty flush rebuilds it
    }
    let data: { version?: number; entries?: Record<string, unknown> };
    try {
      data = JSON.parse(raw) as { version?: number; entries?: Record<string, unknown> };
    } catch {
      return; // corrupt cache → rebuild on the next flush
    }
    if (data.version !== PERSISTENT_CACHE_VERSION || typeof data.entries !== "object" || data.entries === null) {
      return;
    }
    for (const [id, entry] of Object.entries(data.entries)) {
      const e = entry as { mtimeMs?: unknown; size?: unknown; frontmatter?: unknown };
      if (
        e && typeof e.mtimeMs === "number" && typeof e.size === "number" &&
        typeof e.frontmatter === "object" && e.frontmatter !== null
      ) {
        persistentCache.set(id, { mtimeMs: e.mtimeMs, size: e.size, frontmatter: e.frontmatter as Record<string, unknown> });
      }
    }
  }

  /** Write the in-memory persistent cache to disk IF the batch operation dirtied
   *  it. No-op when clean; silent no-op on write failure (the cache is an
   *  optimization — a read-only store / disk-full / permission error must never
   *  break `task list`). Atomic (tmp + rename): a crash leaves either the old or
   *  the new file, never a torn one. */
  function flushPersistentCache(): void {
    if (!persistentCacheDirty) return;
    persistentCacheDirty = false;
    try {
      // Prune entries whose task file no longer exists so the cache does not grow
      // unbounded as the store's backlog shrinks.
      const liveIds = new Set(listIds());
      for (const id of [...persistentCache.keys()]) {
        if (!liveIds.has(id)) persistentCache.delete(id);
      }
      const payload = JSON.stringify({ version: PERSISTENT_CACHE_VERSION, entries: Object.fromEntries(persistentCache) });
      const tmpPath = `${persistentCachePath}.tmp`;
      fs.writeFileSync(tmpPath, payload, "utf8");
      fs.renameSync(tmpPath, persistentCachePath);
    } catch {
      // swallow — cache is an optimization, never a correctness input
    }
  }

  /** AC2 guard: the persistent cache JSON-round-trips the frontmatter, so a
   *  frontmatter carrying a type JSON cannot faithfully encode (Date, Map, Set,
   *  function, ...) must NOT be persisted — serving a silently-mangled reload
   *  (Date → ISO string, Map → {}) would violate "data consistent with a direct
   *  parse". Such entries are simply never cached persistently (the in-process
   *  parsedCache still holds the exact parse). The real store's frontmatter is
   *  all JSON-safe (scanned 2026-08-13, 1110/1110), so this is a defensive net,
   *  not the hot path. */
  function isJsonSafe(v: unknown): boolean {
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return true;
    if (Array.isArray(v)) return v.every(isJsonSafe);
    if (v instanceof Date || v instanceof Map || v instanceof Set) return false;
    if (typeof v === "object") return Object.values(v as Record<string, unknown>).every(isJsonSafe);
    return false; // undefined, function, symbol, bigint
  }

  // QX-018 (experiment 4, iteration 4): get() now includes updatedAt (file mtime
  // in ms) to close UQ-015 (task_get MCP response missing updatedAt field) and
  // enable the detail-page "last updated" display. The stat() call is cheap
  // (one fs.statSync on the already-located file) and consistent with list()'s
  // own mtime inclusion. Gate checks, childrenStatus, and other internal callers
  // already ignore unknown fields so no behavioral regression results.
  /**
   * The WORKING-TREE read (the pre-2026-12-15 `get()`).
   *
   * ⛔ This is the WRITE face's own read and the GATE's read — never the published read face:
   *   · `write()` / `appendNote()` return their post-write view through it (a write must report what
   *     it just wrote, not what the merge target still says);
   *   · `check()` and `depsReadinessForTask()` judge the tree the work actually lives in (a worker's
   *     task worktree, where the AC ticks it is asserting are on disk and NOT yet on develop);
   *   · `childrenStatus()` likewise.
   * The published read surfaces — `get()` / `list()` / `listWithMalformed()` / `queryPage()` —
   * layer the merge-target authority on top of this (see `applyMergetargetProvenance`).
   *
   * @returns the task view-model, or null if not found
   */
  function readDisk(id: string): (Task & { updatedAt?: number }) | null {
    const taskFile = path.join(tasksDir, `${id}.md`);
    // fs.statSync(taskFile) has no options, so it returns fs.Stats (numbers), not BigIntStats.
    // `ReturnType<typeof fs.statSync>` resolves to the bigint overload's union (number|bigint
    // fields), which breaks the parsedCache/toViewModel number types (ts-typecheck-gate M63 red).
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(taskFile);
    } catch {
      // stat failed (file absent or a transient race) — fall through; readRaw
      // below re-asserts absence and returns the same null contract.
    }
    const cached = stat ? parsedCache.get(id) : undefined;
    if (cached && cached.mtimeMs === stat!.mtimeMs && cached.size === stat!.size) {
      // Cache hit: rebuild the view-model from the cached parse (no
      // readFileSync, no YAML.parse). Clone the mutable array fields so a
      // caller mutating the returned task can never poison the shared cache.
      return toViewModel({
        ...cached.frontmatter,
        labels: (cached.frontmatter.labels as string[] | undefined)?.slice() ?? [],
        children: (cached.frontmatter.children as string[] | undefined)?.slice() ?? [],
      }, cached.body, stat!.mtimeMs, id);
    }
    // Persistent-cache hit: the YAML parse survived a previous process. Confirm
    // the file's frontmatter block is still intact, then serve the cached
    // frontmatter with a freshly-read body (bodies are never cached, so they
    // cannot go stale). Falls through to the cold parse when the block is gone
    // (a file corrupted in place must fail loudly, exactly like the cold path).
    const pCached = stat ? persistentCache.get(id) : undefined;
    if (pCached && pCached.mtimeMs === stat!.mtimeMs && pCached.size === stat!.size) {
      // Direct readFileSync (no existsSync — get() already stat'd this file):
      // the whole body read is the one cost a persistent hit cannot avoid.
      let pRaw: string | null = null;
      try {
        pRaw = fs.readFileSync(taskFile, "utf8");
      } catch {
        // file vanished between stat and read → fall through; the cold readRaw
        // below re-asserts absence and returns the same null contract.
      }
      if (pRaw !== null) {
        const pm = FRONTMATTER_RE.exec(pRaw);
        if (pm) {
          const pBody = pm[2] ?? "";
          const pFrontmatter = pCached.frontmatter;
          parsedCache.set(id, { mtimeMs: stat!.mtimeMs, size: stat!.size, frontmatter: pFrontmatter, body: pBody });
          return toViewModel({
            ...pFrontmatter,
            labels: (pFrontmatter.labels as string[] | undefined)?.slice() ?? [],
            children: (pFrontmatter.children as string[] | undefined)?.slice() ?? [],
          }, pBody, stat!.mtimeMs, id);
        }
      }
    }
    const raw = readRaw(id);
    if (raw === null) return null;
    const { frontmatter, body } = parse(raw);
    if (stat) {
      parsedCache.set(id, { mtimeMs: stat.mtimeMs, size: stat.size, frontmatter, body });
      // AC2: only persist frontmatter that survives a JSON round-trip byte-for-
      // byte; a non-JSON-safe frontmatter stays in-process-only (still exact).
      if (isJsonSafe(frontmatter)) {
        persistentCache.set(id, { mtimeMs: stat.mtimeMs, size: stat.size, frontmatter });
        persistentCacheDirty = true;
      }
    }
    return toViewModel(frontmatter, body, stat ? stat.mtimeMs : undefined, id);
  }

  function toViewModel(
    frontmatter: Record<string, unknown>,
    body: string,
    updatedAt?: number,
    fallbackId?: string,
  ): Task & { updatedAt?: number } {
    const children = (frontmatter.children as string[] | undefined) ?? [];
    // gap-serve-task-list-dies-on-one-malformed-task: a task file whose
    // frontmatter lacks `id:` must NOT surface as `id: undefined` — the
    // filename IS the storage key (listIds() derives it from `<id>.md`), so it
    // is the natural fallback. The fallback keeps the view-model internally
    // consistent (CLI/Web UI never see `id: undefined`), and the `malformed`
    // marker preserves the diagnosis — fallback is NOT a fix. Previously a
    // missing `id:` silently produced `id: undefined`, which crashed the web
    // task list at serve-handlers.ts:607 (`t.id.indexOf("-")`) and took down
    // 100% of the UI for 0.5% malformed data.
    const rawId = frontmatter.id as string | undefined;
    const idMissing = typeof rawId !== "string" || rawId.length === 0;
    const resolvedId = idMissing
      ? (typeof fallbackId === "string" ? fallbackId : "")
      : rawId;
    const existingExtra = (frontmatter.extra as Record<string, unknown> | undefined) ?? {};
    const extra: Record<string, unknown> = { ...existingExtra };
    if (idMissing) {
      const existing = Array.isArray(existingExtra.malformed) ? (existingExtra.malformed as string[]) : [];
      extra.malformed = [...new Set([...existing, "missing-id"])];
    }
    // gap-abi-status-lifecycle-vocab-scattered-no-named-type: the disk-read status
    // boundary. A status frontmatter value outside the five-word lifecycle vocab is
    // REJECTED (fail-closed — hard rule 3b: an unreadable value must not look valid):
    // it is coerced to the canonical `todo` and flagged `invalid-status` in
    // `extra.malformed`, so a stray `status: reddy` can never silently surface as a
    // legal-looking `Task.status` string downstream.
    const rawStatus = frontmatter.status;
    const status: TaskStatus | null = isTaskStatus(rawStatus) ? rawStatus : null;
    if (status === null && rawStatus !== undefined) {
      const existing = Array.isArray(existingExtra.malformed) ? (existingExtra.malformed as string[]) : [];
      extra.malformed = [...new Set([...existing, "invalid-status"])];
    }
    const vm: Task & { updatedAt?: number } = {
      id: resolvedId,
      title: frontmatter.title as string,
      status: status ?? TASK_STATUS.TODO,
      labels: (frontmatter.labels as string[] | undefined) ?? [],
      parent: (frontmatter.parent as string | null | undefined) ?? null,
      children,
      // role is derived, never stored (design §2): children non-empty => compound
      role: (children.length > 0 ? "compound" : "primitive") as Task['role'],
      extra,
      body,
      // gap-webui-goal-task-rollup-via-shared-summary-cache: surface the top-level goal_ac
      // (task→AC linkage, G7) in the view-model so read surfaces can consume the structured
      // relationship. null = unset (缺值 = 未查, distinguishable from a concrete AC id), never a
      // fabricated value. Previously goal_ac was WRITE-only: task_write accepted it, task_list
      // silently dropped it — the relationship was recorded but no read surface could see it.
      goal_ac: typeof frontmatter.goal_ac === "string" ? frontmatter.goal_ac : null,
      // gap-abi-task-view-model-omits-depends-on: surface the top-level `depends_on` relation edge
      // in the view-model. `task_write` has always accepted it (it is a first-class mcp-server
      // inputSchema field and lands top-level in the file), but no read surface returned it — the
      // only way to audit an edge through the ABI was to grep `tasks/*.md`, which an ABI-only agent
      // (quay:quay-task) structurally cannot do. Projected through the SINGLE kernel rule (top level
      // wins over legacy `extra.depends_on`) so this cannot read a different edge than
      // parseTask/readDependsOn. `null` = the task declares no edge (缺值 = 未查, 硬规则 6 — never
      // conflated with a fabricated empty list, and `depends_on: []` still reads back as `[]`).
      // A fresh array every call (the projection maps into a new array), so a caller mutating the
      // returned task cannot poison the parsed cache — same invariant as labels/children above.
      depends_on: frontmatterDependsOnOrNull(frontmatter),
    };
    // QX-008 (experiment 4, iteration 2): include updatedAt (file mtime as ms
    // since epoch) when the caller provides it. Callers that don't need mtime
    // (e.g. childrenStatus's recursive get() calls) omit it; the list() path
    // always supplies it. Including as ms-since-epoch (number) for easy
    // numeric comparison in sort paths (CLI and Web UI).
    if (updatedAt !== undefined) vm.updatedAt = updatedAt;
    return vm;
  }

  // ── 读面权威：merge-target ref（gap-task-store-read-authority-develop-ref，人 2026-12-15 裁定）───
  // 本 store 的读面（get / list / listWithMalformed / queryPage）把 `status` 换成**权威载体**上的
  // 读数，并带上来源标记（`readFrom` / `readFromRef`）。它替换的是 `readDisk()` 给出的 status，
  // 其余字段（body / AC 勾选 / labels / goal_ac / depends_on / updatedAt）仍来自工作树——那正是
  // 在飞工作唯一存在的地方（worker 在 task worktree 里勾 AC，develop 上还没有）。
  //
  // 解析一次、整进程复用：git 工作树根与工作区声明不会在一次进程内改变。`refSha` ⛔ 不缓存——
  // 它每次都变（长驻的 MCP server 会读到陈旧 sha，那是「代理量被当直接量」）。
  let authorityMemo: ReadAuthority | null = null;
  function readAuthority(): ReadAuthority {
    if (authorityMemo === null) authorityMemo = resolveReadAuthority(tasksDir);
    return authorityMemo;
  }

  /** ref 上的原始文件内容 → status。⛔ 不套用盘上读的 `todo` 兜底：ref 上写着一个读不懂的
   *  status 时，正确答案是「读不到」（not-evaluated），不是把它显示成 todo（硬规则 3b）。 */
  function statusFromRefText(text: string): TaskStatus | null {
    const m = FRONTMATTER_RE.exec(text);
    if (!m) return null;
    const fm = parseFrontmatterCompletely(m[1]);
    const raw = (fm as Record<string, unknown>).status;
    return isTaskStatus(raw) ? raw : null;
  }

  /** 一条 ref 读数 → 读面投影（status + 来源）。⛔ 四态互不折叠。 */
  function provenanceOf(reading: TaskRefReading): {
    status: TaskStatus | null;
    readFrom: string;
    readFromRef: { ref: string | null; sha: string | null; reason: string | null };
  } {
    if (reading.kind === "present") {
      const status = statusFromRefText(reading.text ?? "");
      if (status === null) {
        return {
          status: null,
          readFrom: "not-evaluated",
          readFromRef: {
            ref: reading.ref,
            sha: reading.refSha,
            reason: "status-unreadable-on-merge-target",
          },
        };
      }
      return {
        status,
        readFrom: `merge-target:${reading.ref}`,
        readFromRef: { ref: reading.ref, sha: reading.refSha, reason: null },
      };
    }
    if (reading.kind === "absent") {
      return {
        status: null,
        readFrom: "absent-on-merge-target",
        readFromRef: { ref: reading.ref, sha: reading.refSha, reason: null },
      };
    }
    return {
      status: null,
      readFrom: "not-evaluated",
      readFromRef: { ref: reading.ref, sha: reading.refSha, reason: reading.reason },
    };
  }

  /** 把一个盘上视图换成读面视图。`reading === null` ⇒ 本工作区没声明权威载体 ⇒ 原样返回
   *  （与今日逐字相同，不带 readFrom）。 */
  function applyReadAuthority(
    t: Task & { updatedAt?: number },
    reading: TaskRefReading | null,
  ): TaskRead {
    if (reading === null) return t;
    const p = provenanceOf(reading);
    return { ...t, status: p.status, readFrom: p.readFrom, readFromRef: p.readFromRef };
  }

  /** 单任务读数（`get` 面）。inactive / absent-on-disk 都返回 null。 */
  function readingFor(id: string): TaskRefReading | null {
    const a = readAuthority();
    if (!a.active) return null;
    return readTaskFileAtRef(a, id);
  }

  /** 整店读数的**快照**（list / queryPage 面共用）：**一次**批量读（`ls-tree` + 未命中 blob 的
   *  一次 `cat-file`），不是每任务一次。
   *
   *  ⛔ 它**不**为盘上每个 id 预先构造一条读数。曾经如此，那让「只返回 1 条」的分页请求也付出
   *  O(库大小) 的 Map 构造——正是 tasks/gap-task-read-authority-ref-batch-reread-per-page AC6
   *  要消灭的规模相关性（blob 读取已经消掉，这一层是纯 CPU 的剩余部分）。投影改在
   *  `readingFromBatch()` 里**按需**做：调用方只读它真要返回的那几条。 */
  function refBatch(): ReturnType<typeof readTaskFilesAtRef> | null {
    const a = readAuthority();
    if (!a.active) return null;
    return readTaskFilesAtRef(a);
  }

  /** 快照里取一条（按需投影）。ref 是**完整**的（快照本身就是 ref 上的全集），所以「不在快照里」
   *  就是 `absent`——不是「并发新建，退回单条读」：那会为同一个问题再 spawn 一次 git。
   *  ⛔ 四态不折叠（硬规则 3b）：ref 读不成时每条都是 `not-evaluated`，⛔ 不是「ref 上什么都没有」。 */
  function readingFromBatch(batch: ReturnType<typeof readTaskFilesAtRef> | null, id: string): TaskRefReading | null {
    if (batch === null) return null;
    const a = readAuthority();
    if (batch.kind === "not-evaluated") {
      return { kind: "not-evaluated", text: null, ref: a.ref, refSha: null, reason: batch.reason };
    }
    const text = batch.files.get(id);
    if (text === undefined) {
      return { kind: "absent", text: null, ref: a.ref, refSha: batch.refSha, reason: null };
    }
    return { kind: "present", text, ref: a.ref, refSha: batch.refSha, reason: null };
  }

  /**
   * THE published read (`task_get` / `quay-native task get`) — status 取自权威载体，并带来源标记。
   * The write face and the gates call `readDisk()` instead.
   */
  function get(id: string): TaskRead | null {
    const t = readDisk(id);
    if (t === null) return null;
    return applyReadAuthority(t, readingFor(id));
  }

  /**
   * QN-012: given a task view-model, resolve the live status of each of its
   * declared `children` ids. A child id that does not resolve to an existing
   * task file reports status `"missing"` — a distinct, real failure mode,
   * never silently treated as `"done"`.
   *
   * QN-016 (iteration 7): made recursive. Iteration 6's independent audit
   * found the original version only read `child.status` directly — one
   * level deep — so a `done` child whose own grandchild had reverted would
   * still be reported `"done"`. Now: a child that is itself compound (has
   * its own children) is only reported `"done"` if its stored status is
   * `"done"` AND its own (recursively derived) children are all `"done"`.
   * If the child's stored status says `"done"` but its subtree is not
   * actually fully done, it is reported as the distinct status
   * `"stale-done"` — nameable and distinguishable from an honestly
   * incomplete child (`"todo"`/`"ready"`) or a dangling reference
   * (`"missing"`), matching this file's existing convention of naming
   * failure modes explicitly rather than collapsing them.
   *
   * Cycle-safety: `visited` tracks ids seen earlier in the *current* walk
   * (this call plus its own ancestors' calls, threaded through the
   * recursion). A child id that reappears within its own ancestry is
   * reported `"missing"` for the purposes of this check — a cyclic
   * parent/children graph is a data-integrity bug this gate must not crash
   * or hang on, not a case worth full cycle-detection tooling for (G5).
   */
  function childrenStatus(t, visited = new Set()) {
    if (visited.has(t.id)) {
      // Should not normally be reached (callers guard before recursing),
      // but kept as a defensive no-op-safe fallback.
      return [];
    }
    const nextVisited = new Set(visited);
    nextVisited.add(t.id);
    return (t.children || []).map((childId) => {
      if (nextVisited.has(childId)) {
        return { id: childId, status: "missing" };
      }
      const child = readDisk(childId);
      if (!child) return { id: childId, status: "missing" };
      if (child.role === "compound") {
        const grandkids = childrenStatus(child, nextVisited);
        const subtreeOk = grandkids.every((g) => g.status === TASK_STATUS.DONE);
        const status = child.status === TASK_STATUS.DONE && !subtreeOk ? "stale-done" : child.status;
        return { id: childId, status, childrenStatus: grandkids };
      }
      return { id: childId, status: child.status };
    });
  }

  /** The list-filter predicate, over a task VIEW-MODEL (so it sees the same status
   *  coercion / id fallback / label normalisation `toViewModel` gives every other
   *  reader — never the raw frontmatter, which would let an illegal `status:` filter
   *  differently here than it renders elsewhere). Shared by the body-aware walk
   *  (`walkTasks`) AND the frontmatter-only index walk (`queryPage`), so the two can
   *  never disagree about which tasks match.
   *
   *  `sq` is the pre-lowercased `search` needle, or null when no search was asked
   *  for. `search` is the ONE body-dependent clause: a caller on the index path
   *  (no body read) MUST pass a task whose `body` it is willing to match against —
   *  `queryPage` documents why it never combines the two. */
  function matchesListFilter(
    t: TaskRead,
    filter: { status?: string; label?: string | string[]; prefix?: string },
    sq: string | null,
  ): boolean {
    if (filter.status && t.status !== filter.status) return false;
    if (filter.label !== undefined) {
      // gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp: `label`
      // accepts a string (single filter, the ABI's original shape) OR an array
      // (AND-join — the semantics Core's MCP/CLI/Web surfaces have always applied
      // client-side; the array form lets them push the work down instead).
      const wanted = Array.isArray(filter.label) ? filter.label : [filter.label];
      const have = t.labels || [];
      if (wanted.length > 0 && !wanted.every((l) => have.includes(l))) return false;
    }
    if (filter.prefix && !t.id.toUpperCase().startsWith(filter.prefix.toUpperCase())) return false;
    if (sq && !((t.title + " " + stripHeadings(t.body)).toLowerCase().includes(sq))) return false;
    return true;
  }

  // gap-one-unparseable-task-takes-down-the-whole-board: the per-task walk
  // shared by list() and listWithMalformed(). One file whose frontmatter fails
  // to parse must poison exactly its own entry, never the whole store —
  // `onError(id, err)` is invoked for that one file so the caller decides how
  // to surface it (list() re-throws — the historical all-or-nothing behavior
  // is a CLEAR error, safe degradation per DIR-001; listWithMalformed()
  // collects it into a machine-readable failure list).
  function walkTasks(
    filter: { status?: string; label?: string | string[]; prefix?: string; search?: string },
    onError: (id: string, err: unknown) => void,
  ): TaskRead[] {
    const tasks: TaskRead[] = [];
    // 读面权威：整店 ref 读数**一次**批量取（refBatch —— `ls-tree` + 未命中 blob 的一次批量
    // `cat-file`），再逐条按需投影；
    // ⛔ 不在这里调 get()——那是每任务两次 git spawn，2000 条任务就是 4000 次。
    const refReadings = refBatch();
    // gap-serve-search-timeout-all-body-fetch: precompute the lowercased search
    // needle once per walk (not once per task). The search matches title + body
    // (with heading lines stripped), case-insensitively — the same predicate the
    // web UI's client-side filter used, moved server-side so the MCP round-trip
    // carries only the matches instead of every task's body.
    const sq = filter.search ? filter.search.toLowerCase() : null;
    for (const id of listIds()) {
      let t: (Task & { updatedAt?: number }) | null;
      try {
        t = readDisk(id);
      } catch (err) {
        onError(id, err);
        continue;
      }
      if (t === null) continue;
      const view = applyReadAuthority(t, readingFromBatch(refReadings, id));
      if (!matchesListFilter(view, filter, sq)) continue;
      tasks.push(view);
    }
    return tasks;
  }

  function list(filter: { status?: string; label?: string | string[]; prefix?: string; search?: string } = {}): TaskRead[] {
    // QX-008 (experiment 4, iteration 2): include updatedAt (file mtime in ms)
    // on each task in list results. This lets CLI (--sort updated) and Web UI
    // (?sort=updated) sort by recency without needing a separate fs.stat call
    // at the Core layer. The mtime is read here, once per task, as part of the
    // existing listIds() → get() walk.
    // QX-025 (experiment 4, iteration 6): remove redundant statSync. get() already
    // calls statSync internally (QX-018) and sets updatedAt on the returned
    // view-model. The prior additional statSync block here was a redundant second
    // stat on the same file — removed. Closes UQ-023 (minor: redundant statSync
    // in list() noted by G3 audit, iteration 4).
    //
    // NOTE (gap-one-unparseable-task-takes-down-the-whole-board): list()
    // deliberately KEEPS throwing on a parse failure (onError re-throws). It
    // is the provider's task_list ABI surface — via listWithMalformed() — that
    // becomes tolerant; the CLI's plain `task list` keeps the loud, clear
    // error (DIR-001 safe degradation) rather than silently dropping a file.
    //
    // gap-task-store-parse-cost-0-8s-compounds-suite-slowdown: prime the
    // persistent parse cache before the walk and flush any newly-parsed entries
    // after it, so a fresh-process list only re-parses files that changed.
    ensurePersistentCacheLoaded();
    const tasks = walkTasks(filter, (_id, err) => { throw err; });
    flushPersistentCache();
    return tasks;
  }

  /**
   * gap-one-unparseable-task-takes-down-the-whole-board: the tolerant list.
   * One task file whose frontmatter fails to parse must NOT take down the
   * whole store — it poisons exactly its own row. Returns the parseable tasks
   * PLUS a machine-readable failure list ({ file, error }, where `error` is
   * the YAML parser's own raw message) so callers — the provider's task_list
   * MCP tool, and through it the web board — can surface the bad file visibly
   * instead of 500ing the entire board. `isError` is NOT involved: this is
   * partial success, not a call-level failure.
   */
  function listWithMalformed(
    filter: { status?: string; label?: string | string[]; prefix?: string; search?: string } = {},
  ): { tasks: TaskRead[]; malformed: Array<{ file: string; error: string }> } {
    const malformed: Array<{ file: string; error: string }> = [];
    ensurePersistentCacheLoaded();
    const tasks = walkTasks(filter, (id, err) => {
      malformed.push({ file: `${id}.md`, error: (err as Error).message });
    });
    flushPersistentCache();
    return { tasks, malformed };
  }

  /**
   * gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp: the PAGED
   * list — the shape every list consumer that renders one screen actually needs.
   *
   * WHY THIS EXISTS: `listWithMalformed()` (and `list()`) resolve the WHOLE filtered
   * set and hand back every matching task WITH ITS BODY. On the live store that is
   * 2135 tasks / 14.4 MB of bodies; the Provider ABI round-trip of that payload
   * measured **51.6 s** (MCP) and the Core MCP server is single-threaded, so a
   * concurrent `task_get` (2 ms of real work) queued behind it and timed out
   * (-32001) — the head-of-line block that made the ABI-only `quay:quay-task`
   * subagent structurally unusable. The cost was never the walk (warm: ~40 ms) nor
   * the serialisation (~200 ms): it was that the RESPONSE carried every body
   * regardless of how many the caller asked for.
   *
   * THE FIX, in two phases so the response cost tracks the PAGE, not the STORE:
   *   1. resolve the matching ID SET without reading bodies — from the directory
   *      listing alone when no filter is asked for (zero file reads), otherwise a
   *      frontmatter-only walk (persistent-cache stat + the same `matchesListFilter`
   *      predicate the body-aware walk uses, so the two can never disagree);
   *   2. read the full task (body included) for the page WINDOW only — at most
   *      `pageSize` files, whatever the store's size.
   *
   * ⛔ `search` is the ONE filter that needs a body, so it cannot use phase 1's
   * index: a search request falls back to the body-aware walk (`walkTasks`, i.e.
   * every body read once, matches only carrying bodies onward). That keeps the
   * PRE-EXISTING server-side-search behaviour of `gap-serve-search-timeout-all-
   * body-fetch` intact — the response still carries only the matches.
   *
   * CONTRACT (what the caller may rely on):
   *   - `tasks` is the requested window of the filtered set, in `listIds()` order.
   *   - `total` is the filtered count BEFORE paging (== tasks.length when unpaged).
   *   - `malformed` keeps `listWithMalformed`'s meaning: every file whose frontmatter
   *     failed to parse, collected during the walk phase 1 performed. It is an advisory
   *     side-channel (never counted in `total`), not a claim of a whole-store scan: an
   *     UNFILTERED PAGED query answers from the directory listing, examines no file, and
   *     therefore has nothing to report. `scannedFiles` says WHICH of the two happened, so
   *     a caller can tell "no bad files" from "did not look" (硬规则 3b — an un-evaluated
   *     thing must not read as a clean one).
   *   - Absent `pageSize` ⇒ no paging (whole filtered set), and the walk always runs, so
   *     the unpaged answer is byte-compatible with the pre-existing `listWithMalformed`
   *     result — INCLUDING a complete `malformed` list.
   *   - `includeBody:false` ⇒ phase 2 builds the window from the frontmatter index instead
   *     of `get()`, so no task body is read at all.
   */
  function queryPage(
    filter: { status?: string; label?: string | string[]; prefix?: string; search?: string } = {},
    opts: { page?: number; pageSize?: number; includeBody?: boolean } = {},
  ): {
    tasks: TaskRead[];
    malformed: Array<{ file: string; error: string }>;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    scannedFiles: boolean;
  } {
    const malformed: Array<{ file: string; error: string }> = [];
    ensurePersistentCacheLoaded();
    // 读面权威：整店 ref 读数一次批量取（三次 git spawn），下面两个阶段共用同一份快照——
    // ⛔ 不逐任务 get()（那是每任务两次 git spawn）。
    const refReadings = refBatch();
    const sq = filter.search ? filter.search.toLowerCase() : null;
    const hasIndexFilter =
      Boolean(filter.status) || filter.label !== undefined || Boolean(filter.prefix);
    const isPaged = opts.pageSize !== undefined && opts.pageSize !== null;
    const wantBodies = opts.includeBody !== false;
    const allIds = listIds();
    let matchedIds: string[];
    let scannedFiles: boolean;
    if (sq !== null) {
      // `search` matches body text, so it is the one filter the frontmatter index
      // cannot answer — walk with bodies (the persistent cache still spares the
      // re-parse; only the body read is per-task) and keep the matches' ids.
      matchedIds = [];
      scannedFiles = true;
      for (const id of allIds) {
        let t: (Task & { updatedAt?: number }) | null;
        try {
          t = readDisk(id);
        } catch (err) {
          malformed.push({ file: `${id}.md`, error: (err as Error).message });
          continue;
        }
        if (t === null) continue;
        if (!matchesListFilter(applyReadAuthority(t, readingFromBatch(refReadings, id)), filter, sq)) continue;
        matchedIds.push(id);
      }
    } else if (!hasIndexFilter && isPaged) {
      // Requested as a PAGE with no filter at all: the matching set IS the id set, so
      // phase 1 needs no file I/O — not even a stat. This is what makes an unfiltered
      // page genuinely independent of the store's size for the walk phase; phase 2
      // still reads exactly `pageSize` entries below.
      //
      // ⛔ The no-filter short-circuit is deliberately NOT taken when the request is
      // UNPAGED: `malformed` is derived from the files the walk examined, and the
      // pre-existing whole-set contract is that it is COMPLETE (it is what surfaces a
      // bad task file on the board). Skipping the walk there would turn a complete list
      // into an empty one — "scanned and clean" would become indistinguishable from
      // "never looked" for every existing caller (硬规则 3b). A paged caller has opted
      // into a window, and says so back to the caller via `scannedFiles:false` below.
      matchedIds = allIds;
      scannedFiles = false;
    } else {
      matchedIds = [];
      scannedFiles = true;
      for (const id of allIds) {
        let frontmatter: Record<string, unknown>;
        try {
          const meta = getMeta(id);
          if (meta === null) continue;
          frontmatter = meta.frontmatter;
        } catch (err) {
          malformed.push({ file: `${id}.md`, error: (err as Error).message });
          continue;
        }
        // Same predicate as the body-aware walk — via the same view-model
        // construction, so a coerced status / id fallback / label default can
        // never make the index path select a different set than the walk would.
        // `body` is "" here, which is sound because `search` is handled above
        // (this branch runs only when `sq === null`, so the body clause is dead).
        if (
          !matchesListFilter(
            applyReadAuthority(toViewModel(frontmatter, "", undefined, id), readingFromBatch(refReadings, id)),
            filter,
            null,
          )
        )
          continue;
        matchedIds.push(id);
      }
    }
    const total = matchedIds.length;
    const size = isPaged ? Math.max(0, Math.trunc(opts.pageSize as number)) : total;
    const pageNum = Math.max(1, Math.trunc(opts.page ?? 1));
    const start = isPaged ? (pageNum - 1) * size : 0;
    const windowIds = isPaged ? matchedIds.slice(start, start + size) : matchedIds;
    // Phase 2 — full tasks for the window only. `includeBody:false` builds them from the
    // frontmatter index instead (no readFileSync at all) — the same projection the
    // response layer applies anyway, done one step earlier so the body is never read.
    const tasks: TaskRead[] = [];
    for (const id of windowIds) {
      if (!wantBodies) {
        let fm: Record<string, unknown>;
        let updatedAt: number | undefined;
        try {
          const meta = getMeta(id);
          if (meta === null) continue;
          fm = meta.frontmatter;
          updatedAt = meta.updatedAt;
        } catch (err) {
          malformed.push({ file: `${id}.md`, error: (err as Error).message });
          continue;
        }
        tasks.push(applyReadAuthority(toViewModel(fm, "", updatedAt, id), readingFromBatch(refReadings, id)));
        continue;
      }
      let t: (Task & { updatedAt?: number }) | null;
      try {
        t = readDisk(id);
      } catch (err) {
        malformed.push({ file: `${id}.md`, error: (err as Error).message });
        continue;
      }
      if (t === null) continue;
      tasks.push(applyReadAuthority(t, readingFromBatch(refReadings, id)));
    }
    flushPersistentCache();
    return {
      tasks,
      malformed,
      total,
      page: pageNum,
      pageSize: size,
      totalPages: size > 0 ? Math.ceil(total / size) : 0,
      scannedFiles,
    };
  }

  /** Frontmatter-only read: everything `matchesListFilter` needs EXCEPT the body.
   *  On a persistent-cache hit this is the cache lookup alone — no readFileSync,
   *  which is the entire point (the walk phase of `queryPage` runs once per task
   *  in the store; the body read is what phase 2 restricts to the page window).
   *  A cache MISS falls through to a full parse, which both refreshes the cache
   *  and is where a malformed file is detected (the caller catches and records it).
   *
   *  Correctness note: the persistent cache is keyed on (mtimeMs, size) — the same
   *  heuristic `get()` already documents and accepts. A hit therefore means "this
   *  file is byte-unchanged since a parse that SUCCEEDED", so serving its cached
   *  frontmatter without re-reading cannot invent a match for a file that has since
   *  become unparseable (its size would have changed). */
  function getMeta(id: string): { frontmatter: Record<string, unknown>; updatedAt?: number } | null {
    const taskFile = path.join(tasksDir, `${id}.md`);
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(taskFile);
    } catch {
      // stat failed (file absent or a transient race) — fall through; readRaw below
      // re-asserts absence and returns the same null contract.
    }
    if (stat === null) return null;
    const cached = persistentCache.get(id);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return { frontmatter: cached.frontmatter, updatedAt: stat.mtimeMs };
    }
    const raw = readRaw(id);
    if (raw === null) return null;
    const { frontmatter } = parse(raw);
    if (isJsonSafe(frontmatter)) {
      persistentCache.set(id, { mtimeMs: stat.mtimeMs, size: stat.size, frontmatter });
      persistentCacheDirty = true;
    }
    return { frontmatter, updatedAt: stat.mtimeMs };
  }

  /**
   * M35: given a task id, scan every OTHER task file for ones that
   * currently list `id` in their own `children` array -- the reverse
   * index store.js does not otherwise maintain (mirrors github-client.js's
   * `writeRelations()`, which re-derives its own `buildParentIndex()` from
   * a full issue fetch rather than keeping a standing index). A full
   * directory scan is O(n) in task count; acceptable at this store's scale
   * (explicitly out of scope to add a persistent reverse-index/cache --
   * charter M35-native-relation-sync). Returns ids only (not full
   * view-models) since callers just need the id set for locking/mutation.
   */
  function findCurrentParents(id) {
    const parents = [];
    for (const otherId of listIds()) {
      if (otherId === id) continue;
      const raw = readRaw(otherId);
      if (raw === null) continue;
      const { frontmatter } = parse(raw);
      if (Array.isArray(frontmatter.children) && frontmatter.children.includes(id)) {
        parents.push(otherId);
      }
    }
    return parents;
  }

  /**
   * Remove `childId` from `parentId`'s `children` array on disk, if present.
   * Caller must already hold `parentId`'s lock.
   */
  function removeChildRef(parentId, childId) {
    const raw = readRaw(parentId);
    if (raw === null) return; // parent file vanished concurrently -- nothing to clean up
    const { frontmatter, body } = parse(raw);
    const current = Array.isArray(frontmatter.children) ? frontmatter.children : [];
    if (!current.includes(childId)) return; // already absent (e.g. another writer beat us to it)
    const updated = { ...frontmatter, children: current.filter((c) => c !== childId) };
    fs.writeFileSync(filePathFor(parentId), serialize(updated, body), "utf8");
    invalidateCache(parentId);
  }

  /**
   * Add `childId` to `parentId`'s `children` array on disk, if not already
   * present. Caller must already hold `parentId`'s lock.
   */
  function addChildRef(parentId, childId) {
    const raw = readRaw(parentId);
    if (raw === null) return; // new parent id does not resolve to a real task -- nothing to add to
    const { frontmatter, body } = parse(raw);
    const current = Array.isArray(frontmatter.children) ? frontmatter.children : [];
    if (current.includes(childId)) return; // already present
    const updated = { ...frontmatter, children: [...current, childId] };
    fs.writeFileSync(filePathFor(parentId), serialize(updated, body), "utf8");
    invalidateCache(parentId);
  }

  // ── COMMIT-AFTER-WRITE (gap-abi-missing-commit-delete-dependson-primitives) ──────────────────────
  // task_write / task_delete write to disk; every consumer of task state on the dispatch/lifecycle
  // spine (ready-pool-check / slot-refill / worker-driver / Web UI) reads `git show develop:tasks/
  // <id>.md`, never disk. A disk-only write is therefore dispatch-invisible until something ELSE
  // commits and (when the write happened in a task worktree) ff-merges it into develop — the disk
  // value silently loses to the git-ref value, indistinguishable from "the edit never happened"
  // (CLAUDE.md 硬规则 3b/4b). This block adds a scoped, branch-aware commit primitive to the write
  // path: commit `tasks/<id>.md` ALONE (pathspec, never `-A`), and — when on the main checkout (a
  // branch that is NOT develop and NOT a `task/<id>` worktree branch) — ff-push to develop so the
  // write becomes dispatch-visible. Inside a task worktree the commit lands on the worktree's own
  // branch and develop is left untouched (fan-in ff-merge remains the only path into develop, AC2).

  /** The git root containing `tasksDir`, or null when not inside a git work tree (unit-test temp
   *  dirs / repo-less roots — the commit is then a no-op, never a throw). Memoized: `tasksDir` does
   *  not move for the store's lifetime, so a temp-dir store pays exactly ONE failed `rev-parse`. */
  let _gitRoot: string | null | undefined;
  function resolveGitRoot(): string | null {
    if (_gitRoot !== undefined) return _gitRoot;
    try {
      const out = execFileSync("git", ["-C", tasksDir, "rev-parse", "--show-toplevel"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      _gitRoot = out.trim() || null;
    } catch {
      _gitRoot = null;
    }
    return _gitRoot;
  }

  /** Current branch name of the git root, or null (detached HEAD / not in git). */
  function currentBranch(root: string): string | null {
    try {
      const out = execFileSync("git", ["-C", root, "branch", "--show-current"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      return out.trim() || null;
    } catch {
      return null;
    }
  }

  /** Whether `rel` exists in HEAD (the git blob `HEAD:<rel>`). False when the file was never
   *  committed — the "nothing to stage" guard for deleting an untracked file. */
  function inHead(root: string, rel: string): boolean {
    try {
      execFileSync("git", ["-C", root, "cat-file", "-e", `HEAD:${rel}`], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  }

  /** The sha HEAD resolves to in `root`, or null when it cannot be read (no commits yet, git
   *  failure). Used for a status event's `evidence.commit` — the sha the just-landed write is IN.
   *  ⛔ null, never a guessed value (硬规则 6): the caller records `commit:null` with a reason. */
  function headSha(root: string): string | null {
    try {
      const out = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      return out.trim() || null;
    } catch {
      return null;
    }
  }

  /** ff-push `branch` to develop (fast-forward only, `git push . <branch>:develop`). Non-ff / git
   *  error ⇒ false. The semantic-sync fallback for a forked main checkout is NOT this store's job —
   *  the driver's standing `propagateDocBranchToDevelop` owns that case. */
  function ffPushToDevelop(root: string, branch: string): boolean {
    try {
      execFileSync("git", ["-C", root, "push", ".", `${branch}:develop`], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  }

  // ── gap-store-commit-propagation-field-aware (SPEC-store-commit-unification §5) ────────────────
  // Field-level propagation judgment: a write's strategy is decided by WHO reads the changed field,
  // not WHO wrote it. Three field classes are read ONLY by the task's own fan-in (ac-precheck /
  // flip AC gate / Evidence rendering) and may therefore stay on the task's branch until fan-in:
  //   · AC/DoD checkbox toggles (`- [ ]` ↔ `- [x]`)
  //   · `## Evidence` section content (append/edit — incl. suffixed variants `## Evidence（…）`)
  //   · the task's own goal association (`goal_ac` top-level, `extra.goal` nested)
  // A write whose change set is ONLY these is "self-only": even on a non-`task/*` branch it must
  // NOT ff to develop (the task's own fan-in carries it to develop with the worktree branch).
  // Anything else — new-task creation, status/lifecycle flips, title/labels/parent/children, any
  // non-goal `extra` key, any body edit outside Evidence/checkbox markers — is "must-propagate"
  // and keeps the current behavior (宁可多推、不可少推: a mixed write is never misread as pure-AC).

  /** Order-insensitive deep equality — used only to compare two frontmatter objects field-by-field
   *  with the self-only goal fields masked out. */
  function deepEqualSelfOnly(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (a === null || b === null) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      return a.every((v, i) => deepEqualSelfOnly(v, b[i]));
    }
    if (typeof a === "object" && typeof b === "object") {
      const ak = Object.keys(a as Record<string, unknown>);
      const bk = Object.keys(b as Record<string, unknown>);
      if (ak.length !== bk.length) return false;
      const bs = new Set(bk);
      if (!ak.every((k) => bs.has(k))) return false;
      return ak.every((k) => deepEqualSelfOnly((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
    }
    return false;
  }

  /** Strip the self-only frontmatter fields (`goal_ac`, `extra.goal`) so any OTHER frontmatter
   *  change surfaces as a difference. */
  function stripSelfOnlyFrontmatter(fm: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fm)) {
      if (k === "goal_ac") continue;
      if (k === "extra") {
        const e = v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {};
        delete e.goal;
        out[k] = e;
        continue;
      }
      out[k] = v;
    }
    return out;
  }

  /** Normalize the body's self-only changes: (a) AC/DoD checkbox markers → canonical `[·]` so a
   *  `- [ ]`↔`- [x]` toggle is invisible; (b) the ENTIRE `## Evidence` section (heading + content,
   *  incl. suffixed variants) is stripped, so appending/editing/removing evidence — read only by
   *  the task's own fan-in — is invisible too. */
  function maskSelfOnlyBody(body: string): string {
    let out = body.replace(/^([ \t]*[-*][ \t]+)\[[ xX~]\]([ \t]+)/gm, "$1[·]$2");
    for (;;) {
      const m = /^##[ \t]+Evidence\b.*$/m.exec(out);
      if (!m) break;
      const headingStart = m.index;
      const contentStart = m.index + m[0].length;
      const rest = out.slice(contentStart);
      const next = /^##[ \t]/m.exec(rest);
      const contentEnd = contentStart + (next ? next.index : rest.length);
      out = out.slice(0, headingStart) + out.slice(contentEnd);
    }
    // Strip a trailing Evidence section leaves its leading blank-line separator as trailing
    // whitespace (before ends at the previous section, after ends with the separator). Trailing
    // whitespace is not a field — trim it so an Evidence-only append compares equal (end-of-file
    // whitespace is not read by any consumer).
    return out.trimEnd();
  }

  /** Field-level change classification: "self-only" iff the ONLY differences between the before
   *  and after (frontmatter + body) are the three self-only field classes above. */
  function classifyTaskWriteChange(
    beforeFrontmatter: Record<string, unknown>,
    beforeBody: string,
    afterFrontmatter: Record<string, unknown>,
    afterBody: string,
  ): "self-only" | "must-propagate" {
    if (!deepEqualSelfOnly(stripSelfOnlyFrontmatter(beforeFrontmatter), stripSelfOnlyFrontmatter(afterFrontmatter))) {
      return "must-propagate";
    }
    if (maskSelfOnlyBody(beforeBody) !== maskSelfOnlyBody(afterBody)) return "must-propagate";
    return "self-only";
  }

  /** GOAL-011 AC-220（gap-store-commit-propagation-log，退出条件①②的直接生产证据）：把
   *  `commitTaskWrite` 每一次「committed:true」的传播决定追加写入
   *  `<root>/.quay/store-commit-propagation.jsonl`（gitignored 运行时日志，worker-outcome.jsonl
   *  同族）——这是该函数自己的决定，不是从 ff-red 率反推的间接信号（硬规则「推论三」：measure the
   *  actual production carrier, not a downstream noisy symptom）。⛔ 日志写入失败不得影响真实的
   *  commit/propagate 结果（best-effort、try/catch 吞掉）——观测不得阻塞主执行
   *  （observation-must-not-block-main-execution，人 2026-08-30 裁定）。 */
  function logPropagationOutcome(root: string, rec: {
    id: string;
    verb: "task_write" | "task_delete";
    changeKind: "self-only" | "must-propagate";
    branchClass: "develop" | "task-branch" | "other";
    propagated: boolean;
  }): void {
    try {
      const file = path.join(root, ".quay", "store-commit-propagation.jsonl");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...rec }) + "\n", "utf8");
    } catch {
      // best-effort telemetry — never let a log-write failure affect the real commit outcome.
    }
  }

  /** Commit `tasks/<id>.md` (branch-aware) after a successful write/delete, delegating the git
   *  add/commit to the shared primitive `commitStoreWrite` (SPEC-store-commit-unification §3) and
   *  keeping only this store's own branch-aware ff-to-develop propagation. Returns
   *  `{ committed, propagated, status }` — honest, distinguishable outcomes, never "silent success"
   *  (硬规则 3b):
   *    status "committed"  — the change is on the current branch's git history (propagated reports
   *                          whether it also reached develop).
   *    status "not-in-git" — the store's tasksDir is not inside a git work tree (unit-test temp
   *                          dirs): a deliberate no-op, NOT a failure.
   *    status "nothing"    — nothing to stage/commit (deleting a never-committed untracked file, or
   *                          a byte-identical write the primitive restored to HEAD).
   *    status "failed"     — the git add/commit itself errored: a REAL failure (the disk change is
   *                          not on any branch's history).
   *  Callers log only `failed` — the other non-committed states are expected and must not be
   *  mistaken for a broken commit. */
  function commitTaskWrite(id: string, verb: "task_write" | "task_delete", changeKind: "self-only" | "must-propagate" = "must-propagate"): { committed: boolean; propagated: boolean; status: "committed" | "not-in-git" | "nothing" | "failed"; commit: string | null } {
    const root = resolveGitRoot();
    if (root === null) return { committed: false, propagated: false, status: "not-in-git", commit: null };
    const rel = path.join("tasks", `${id}.md`);
    // "nothing" guard BEFORE delegating: deleting a never-committed untracked file has no index
    // entry to stage — a DISTINGUISHABLE no-op, never conflated with "failed" (硬规则 3b). The
    // primitive's four states have no "nothing" (SPEC §3), so this edge stays here.
    if (!fs.existsSync(path.join(root, rel)) && !inHead(root, rel)) {
      return { committed: false, propagated: false, status: "nothing", commit: null };
    }
    const res = commitStoreWrite({
      relPath: rel,
      kind: "tasks",
      id,
      action: verb,
      root,
      propagate: "none", // branch-aware ff below; the primitive's "develop" is too coarse for task/ branches
    });
    if (res.outcome === "not-in-git") return { committed: false, propagated: false, status: "not-in-git", commit: null };
    if (res.outcome === "unchanged") return { committed: false, propagated: false, status: "nothing", commit: null };
    if (res.outcome === "failed") return { committed: false, propagated: false, status: "failed", commit: null };
    // The sha that carries the write — read AFTER the commit landed, so the status-event's
    // `evidence.commit` names the commit this write is in (contract v1's ordering; the same reading
    // ready-pool-check's `revParseHead` performs). Read once, up front: every arm below returns
    // `committed: true` and the same HEAD.
    const commit = headSha(root);
    const branch = currentBranch(root);
    if (branch === null || branch === "develop") {
      // detached HEAD, or already on develop — nothing further to propagate.
      const propagated = branch === "develop";
      logPropagationOutcome(root, { id, verb, changeKind, branchClass: "develop", propagated });
      return { committed: true, propagated, status: "committed", commit };
    }
    if (branch.startsWith("task/")) {
      // Task worktree: commit to the worktree's own branch only; fan-in ff-merge is the sole path
      // into develop (AC2 negative control).
      logPropagationOutcome(root, { id, verb, changeKind, branchClass: "task-branch", propagated: false });
      return { committed: true, propagated: false, status: "committed", commit };
    }
    if (verb === "task_write" && changeKind === "self-only") {
      // Self-only write (AC ticks / Evidence / goal association) on a non-task/* branch: do NOT ff
      // to develop — the task's own fan-in carries it to develop with the worktree branch
      // (gap-store-commit-propagation-field-aware, SPEC §5).
      logPropagationOutcome(root, { id, verb, changeKind, branchClass: "other", propagated: false });
      return { committed: true, propagated: false, status: "committed", commit };
    }
    const propagated = ffPushToDevelop(root, branch);
    logPropagationOutcome(root, { id, verb, changeKind, branchClass: "other", propagated });
    return { committed: true, propagated, status: "committed", commit };
  }

  /**
   * Raw file write — used by both `task create` (internal convenience,
   * not part of the ABI surface table but needed to seed tasks) and `edit`.
   *
   * M35: writing `parent` is now bidirectional, matching the github
   * provider's `writeRelations()` contract (github-client.js ~L771-830):
   * it removes `id` from every OTHER task's `children` array that
   * currently lists it (reassignment or unset), and adds `id` to the new
   * parent's `children` array (if not already present). `children` and
   * `parent` fields, when both supplied in one call, are applied
   * independently in the same order github uses (children first, then
   * parent) -- there is no interaction between them (this task's own
   * `children` lives in its own file; its `parent` link's mirror lives in
   * some OTHER task's file).
   *
   * Lock-order / deadlock strategy: a parent-field write touches multiple
   * files (child + old parent(s) + new parent), unlike every other field
   * write() handles (single-file). To avoid a lock-order deadlock between
   * two concurrent multi-file writers, the full set of ids this call needs
   * is determined FIRST (via an unlocked `findCurrentParents()` pre-scan --
   * see below for why an unlocked scan is safe here), then ALL locks for
   * that set are acquired together via `withLocks()`, which sorts ids into
   * one fixed global order before acquiring any of them (see withLocks()'s
   * own comment). This guarantees two concurrent writers touching an
   * overlapping id set always acquire their shared locks in the same
   * relative order, so neither can be stuck holding lock A while waiting on
   * lock B that the other holds while waiting on A.
   *
   * The pre-scan itself is unlocked (a plain read, not inside any lock) and
   * so is inherently racy against a concurrent parent-write finishing
   * between the scan and the lock acquisition -- but this is safe, not just
   * tolerated: the CHILD's own lock is always in the acquired set (it is
   * `id` itself), so once all locks are held, the parent-removal step
   * below re-reads each candidate parent's file fresh (not the pre-scan's
   * stale snapshot) and only removes `id` if it is still actually present
   * (`removeChildRef` no-ops if absent) -- so a parent added or removed by
   * a racing writer between the scan and the lock acquisition is simply
   * re-validated, never blindly trusted. The only residual gap: a NEW
   * concurrent parent relationship created *after* this call's lock set is
   * fixed, naming an id outside that set, cannot be seen by this call --
   * but that writer will itself acquire this child's lock (since it too
   * must lock the child to write it) and will run either fully before or
   * fully after this call, never interleaved, so no corruption results,
   * only ordinary last-writer-wins sequencing (identical to every other
   * field this store already handles).
   */
  function write(id: string, { title, status, labels, parent, children, extra, body, depends_on, goal_ac, expectedStatus, actorKind, correlationId, sessionId }: { title?: string; status?: string; labels?: string[]; parent?: string | null; children?: string[]; extra?: Record<string, unknown>; body?: string; depends_on?: string[]; goal_ac?: string; expectedStatus?: string; actorKind?: string; correlationId?: string; sessionId?: string }, opts?: { commit?: boolean; create?: boolean }): (Task & { updatedAt?: number }) | null {
    // gap-task-status-events-abi-writes-and-creation: the three PROVENANCE fields above are NOT task
    // fields — they never reach `serialize()` (the frontmatter is built from the explicit assignments
    // below, so an unknown key in the destructured input can only be dropped, never written). They are
    // what the caller knows about WHO is writing and why, and they ride the ABI call because the
    // status-event record is emitted here while the front-door identity is only known up there.
    // COMMIT-AFTER-WRITE (gap-abi-missing-commit-delete-dependson-primitives): commit-by-default,
    // opt-out per call via `{ commit: false }` (multi-file batch editors commit once at the end).
    const commit = opts?.commit !== false;
    // gap-quay-native-task-create-duplicate-id-prepends-frontmatter: opt-in CREATE semantics.
    // `write()` is shared by create and edit; only the create path asserts "this id must be free"
    // (see AlreadyExistsError). Default false keeps every existing `task edit` / task_write call
    // byte-for-byte unchanged — an edit of an id that does not exist still creates it, exactly as
    // before (that is `edit`'s documented upsert behavior, not a defect).
    const create = opts?.create === true;
    if (status && !VALID_STATUSES.includes(status)) {
      throw new Error(
        `invalid status "${status}" — must be one of ${VALID_STATUSES.join(", ")}`
      );
    }

    const parentWriteRequested = parent !== undefined;
    // Unlocked pre-scan (see write()'s own doc comment above for why this
    // is safe): determine which ids we need to lock BEFORE acquiring any
    // lock, so withLocks() can sort the complete set into one fixed order.
    const oldParentIds = parentWriteRequested ? findCurrentParents(id) : [];
    const lockIds = [id, ...oldParentIds];
    if (parentWriteRequested && parent) lockIds.push(parent);

    // QN-006: read-modify-write is lock-protected so CLI and MCP writers
    // (the same store.js core, design §6) never interleave on the same file.
    // gap-store-commit-propagation-field-aware: default "must-propagate" so a NEW file (no before
    // state) and any error path keep the current ff-to-develop behavior — the field-level judgment
    // can only downgrade a write to "self-only", never the other way.
    let writeChangeKind: "self-only" | "must-propagate" = "must-propagate";
    // The transition readings the status event is built from, hoisted OUT of the lock closure: the
    // event is appended after the commit (硬规则 7 — the file is the product, the event its trace),
    // and the commit happens after the lock is released. `written` is the exact content the writer
    // put on disk (the event's `statusBlobSha` — the same value `git show <commit>:tasks/<id>.md`
    // hashes to). Both stay unset when the closure throws (a CAS refusal, a create guard, a failed
    // YAML validation): nothing was written, so nothing is traced.
    // `beforeStatus` is `null` both for a CREATION and before the closure has run; the closure only
    // ever runs to completion on a path that writes, so an unset pair is unreachable at the emit site
    // (a throw skips the emit entirely).
    let beforeStatus: string | null = null;
    let written: string | null = null;
    let afterStatus: string | null = null;
    const result = withLocks(lockIds, () => {
      const existingRaw = readRaw(id);
      // gap-quay-native-task-create-duplicate-id-prepends-frontmatter: the create guard.
      // Placed HERE — inside the lock, before any mutation — for two reasons:
      //   * race-free: a pre-check done by a caller (outside the lock) is TOCTOU — two concurrent
      //     `task create <same-id>` calls would both observe "absent", both proceed, and the second
      //     would silently clobber the first. Inside the lock the loser sees the winner's file.
      //   * zero write: throwing before `fs.writeFileSync` below means the existing file's bytes are
      //     untouched, which is what makes AC1's byte-identical assertion meaningful (a guard that
      //     wrote first and rolled back would pass a status check but not a byte check).
      if (create && existingRaw !== null) {
        throw new AlreadyExistsError(id);
      }
      let frontmatter: Record<string, unknown> = { id, title, status, labels: labels ?? [], parent: parent ?? null, children: children ?? [] };
      let existingBody = "";
      let beforeFrontmatter: Record<string, unknown> | null = null;
      // gap-task-status-events-abi-writes-and-creation: the transition this write performs, read from
      // the SAME frontmatter the writer mutates (⛔ never from a second parse or a re-read).
      // `beforeStatus` stays `null` for a CREATION (no file ⇒ no prior status, which is exactly the
      // record's `from:null`), and is read from the file for an update. `afterStatus` is filled after
      // the assignments below. A write that does not change the status emits NOTHING — a body-only
      // edit is not a transition and must not manufacture one.
      if (existingRaw !== null) {
        const parsed = parse(existingRaw);
        beforeFrontmatter = parsed.frontmatter;
        frontmatter = { ...parsed.frontmatter };
        existingBody = parsed.body;
        beforeStatus = frontmatter.status === undefined || frontmatter.status === null ? null : String(frontmatter.status);
        // QN-015: the CAS check MUST happen here, inside the same lock
        // acquisition already used for the read-modify-write below — checking
        // status before acquiring the lock (or in a separate call) would
        // reopen exactly the TOCTOU race this option exists to close.
        if (expectedStatus !== undefined && frontmatter.status !== expectedStatus) {
          throw new ConflictError(id, expectedStatus, frontmatter.status as string | null);
        }
        // PARK DURABILITY (gap-needs-human-park-overwritten-by-inflight-worker) — see
        // `parkGuardVerdict`'s own comment for the measured defect and the two deliberate exits.
        // The judgment reads the frontmatter THIS write is mutating (never a second parse) and runs
        // inside the same lock acquisition as the CAS check above, so a park landing between the read
        // and the write cannot slip past it.
        let appliedStatus: string | undefined = status;
        if (status !== undefined) {
          const contentWrite =
            title !== undefined ||
            labels !== undefined ||
            parent !== undefined ||
            children !== undefined ||
            extra !== undefined ||
            body !== undefined ||
            depends_on !== undefined ||
            goal_ac !== undefined;
          const parkGuard = parkGuardVerdict({
            diskStatus: beforeStatus,
            requestedStatus: status,
            expectedStatus,
            contentWrite,
          });
          if (parkGuard.verdict === "preserve") {
            // The rest of the patch still lands (a stale worker's AC tick must not be lost);
            // only the status it does not own is dropped — and the substitution is REPORTED, never
            // silent. stderr (not a throw): the write succeeded, and refusing it outright would
            // discard the content half for no gain.
            appliedStatus = undefined;
            console.error(
              `quay-native store: task_write "${id}" carried status "${parkGuard.requested}" in a whole-task write while the task is parked at "${parkGuard.from}" — the park is PRESERVED (send a status-only write, or pass expectedStatus, to leave needs-human deliberately)`
            );
          }
        }
        if (title !== undefined) frontmatter.title = title;
        if (appliedStatus !== undefined) frontmatter.status = appliedStatus;
        if (labels !== undefined) frontmatter.labels = labels;
        // M35: children applied before parent, mirroring github's
        // writeRelations() ordering (the two fields don't interact, but
        // matching the reference order keeps behavior predictable across
        // providers if a future caller ever supplies both at once).
        if (children !== undefined) frontmatter.children = children;
        if (parent !== undefined) frontmatter.parent = parent;
        if (extra !== undefined) frontmatter.extra = extra;
        if (depends_on !== undefined) frontmatter.depends_on = depends_on;
        if (goal_ac !== undefined) frontmatter.goal_ac = goal_ac;
      } else {
        // No existing file: there is no "current status" to compare against,
        // so any expectedStatus is by definition a mismatch (there is
        // nothing to CAS against) — fail closed, not open.
        if (expectedStatus !== undefined) {
          throw new ConflictError(id, expectedStatus, null);
        }
        frontmatter.extra = extra ?? {};
        if (depends_on !== undefined) frontmatter.depends_on = depends_on;
        if (goal_ac !== undefined) frontmatter.goal_ac = goal_ac;
        // DIR-047 (ADR-004 single-source): apply the configured creation
        // default when creating a NEW task with no explicit status.
        // storeDefaultStatus is the per-provider default_task_status from
        // .quay/config.yml (already validated), falling back to "todo" when
        // absent — preserving byte-for-byte backward compatibility.
        if (frontmatter.status === undefined) {
          frontmatter.status = storeDefaultStatus;
        }
      }
      const finalBody = body !== undefined ? body : existingBody;
      // ── AC-1001 / AC-1075 write face ────────────────────────────────────────────────────────────
      // (AC-1001: gap-goal-ac-title-link-unguarded-at-write-face. AC-1075:
      //  gap-ac1075-goal-ac-write-face-scope-achieved-needs-human.)
      // A task whose TITLE names an in-scope goal AC must declare that AC's `goal_ac`:
      // `collectGoalAcTasks` reads AC→task ownership ONLY from that field, so the empty link makes the
      // reading say "no producer exists" while the work is queued or human-held. The first fix derived
      // the field on ONE producer's path (meta-driver autoDrive); this is the point every producer
      // (task_write / CLI / driver filing) passes.
      //   SCOPE = the WIDEST reading this module has (it CONTAINS AC-1075's and AC-1099's):
      //   in-scope ACs are {active, achieved} ACs of an ACTIVE goal PLUS every `draft` AC by STATUS
      //   ALONE (tasks/gap-ac1075-in-scope-set-grows-after-filing — the set GROWS AFTER FILING:
      //   `draft → active` is a goal-store write that never reaches this face, so a creation-time
      //   judgment can only see the draft as it is today; ⛔ that arm reads neither the draft's `goal:`
      //   nor that GOAL's status; AC-1099's draft-superseder arm is a strict SUBSET of it), judged task
      //   statuses are {todo, ready, needs-human}, and a `**PARKED**` body is NOT an exemption.
      //   AC-1001's narrower scope ({active} ACs, {todo, ready}, PARKED exempt) structurally could not
      //   see an achieved AC held by a human — that shape is exactly what AC-1075's criterion failed
      //   on; AC-1075's scope in turn could not see a task naming a still-`draft` AC — the shape AC-1099
      //   and then this task's criterion failed on. The narrower scopes stay available as values
      //   (`AC1001_SCOPE` / `AC1075_SCOPE`) for readers of the older rules; ⛔ this is one judge with
      //   those scopes, not a third judgment.
      //   ⛔ ORDER IS THE POINT: this judgment must sit BEFORE `serialize` below, because a `derive`
      //   verdict has to put the field INTO the bytes. AC-190's refusal further down deliberately sits
      //   AFTER the file write — it can only refuse. Copying that position here would report a
      //   derivation the record never carries.
      //   SCOPE = CREATION ONLY (`existingRaw === null`), the same grandfather semantics as AC-190:
      //   flipping the status of an existing task must never be blocked (this store holds 115 stock
      //   tasks of exactly that shape; AC-1075 measured 3 more that a status flip cannot retro-fix —
      //   those are amended through `task_write`, not by this judgment).
      //   ENABLE CONDITION = the workspace actually HAS a goal layer (`goalCarrierHasRecords`); a
      //   third-party workspace has no in-scope AC to point at, so the rule's premise does not hold
      //   (硬规则 12's mirror). An unreadable in-scope set allows + logs — ⛔ never silently "no ACs".
      const goalDir = path.join(path.dirname(tasksDir), GOAL_CARRIER_DIR_NAME);
      if (existingRaw === null) {
        const goalLayerInUse = goalCarrierHasRecords(goalDir);
        const reading = goalLayerInUse ? acInScopeIds(goalDir) : { evaluated: true, ids: [], unreadable: [] };
        const verdict = judgeGoalAcOnCreate(
          {
            title: frontmatter.title,
            status: frontmatter.status,
            body: finalBody,
            goal_ac: frontmatter.goal_ac,
          },
          { ...AC1075_SCOPE, acIds: reading.evaluated ? reading.ids : null },
        );
        if (verdict.action === "reject") {
          // Nothing has been written yet (serialize / writeFileSync are below), so this refusal has the
          // same zero-write property as the duplicate-id create guard above: no file, no commit, no
          // status event.
          throw new Error(`refusing to create task "${id}": ${verdict.why}`);
        }
        if (verdict.action === "derive" && verdict.goal_ac !== undefined) {
          frontmatter.goal_ac = verdict.goal_ac;
          // Derivation is self-service, but never SILENT: the author's record is being amended on the
          // way in, so the amendment is reported (stderr — the write itself succeeds).
          console.error(
            `quay-native store: task "${id}" names in-scope goal AC ${verdict.goal_ac} in its title but declared no \`goal_ac\` — DERIVED \`goal_ac: ${verdict.goal_ac}\` into the written record (AC-1075; declare it explicitly to make the link the author's own)`
          );
        }
        if (!reading.evaluated) {
          console.error(
            `quay-native store: task "${id}" — the workspace's in-scope goal-AC set could not be read, so the AC-1075 title→goal_ac judgment was NOT evaluated for this write (⛔ not the same as "no in-scope AC")`
          );
        }
      }
      const raw = serialize(frontmatter, finalBody);
      written = raw;
      afterStatus = frontmatter.status === undefined || frontmatter.status === null ? null : String(frontmatter.status);
      // Field-level propagation judgment (SPEC §5) — classify BEFORE the file write so the caller's
      // change set (not a re-read of the just-written file) decides whether to ff to develop.
      if (beforeFrontmatter !== null) {
        writeChangeKind = classifyTaskWriteChange(beforeFrontmatter, existingBody, frontmatter, finalBody);
      }
      const taskFilePath = filePathFor(id);
      // M89 (exp5-DEFECT-YAML-FRONTMATTER-COLON-CRASH): post-write YAML
      // validation — write, then immediately re-parse the frontmatter.
      // On validation failure: restore the prior content (or remove the file if
      // it was newly created) so the store is never left in a corrupted state
      // that would crash task_list for all other tasks.
      fs.writeFileSync(taskFilePath, raw, "utf8");
      // Read-after-write correctness: the file just changed; the (mtimeMs, size)
      // cache key may be UNCHANGED (same-size rewrite in the same mtime tick),
      // so drop any cached parse for this id BEFORE the trailing get() below.
      invalidateCache(id);
      try {
        validateWrittenYaml(taskFilePath, id, frontmatter);
        // ── AC-190 write face (gap-ac190-write-face-rule-unreachable-under-no-verify) ──────────────
        // `delivery-critical` asserts a LONG-TERM guarantee that only the goal layer can back, so a
        // task carrying it cannot be BORN without a top-level `goal_ac`. The judgment is the SAME one
        // the per-round detector and the pre-commit hook run (one function, three moments —
        // packages/quay/src/goal-ac-write-face.ts); ⛔ no second string comparison here.
        //   SCOPE = CREATION ONLY (`existingRaw === null`), which IS the grandfather semantics at the
        //   write face: flipping the status of a pre-existing delivery-critical task without goal_ac
        //   must never be blocked (this repo alone has 115 such stock tasks).
        //   ENABLE CONDITION = the workspace actually HAS a goal layer (≥1 GOAL-/AC- record); a
        //   third-party workspace has no goal layer at all, so `goal_ac` would have nothing to point
        //   at and the rule's premise does not hold ⇒ it must never be blocked (硬规则 12's mirror: do
        //   not impose an unmeasured restriction). ⛔ `goals/` merely EXISTING is not the condition —
        //   quay-init mkdir's it unconditionally, so existence alone is true everywhere.
        if (existingRaw === null) {
          const rejection = writeFaceRejectionOnCreate({
            id,
            rel: path.join("tasks", `${id}.md`), // the store's own rel convention (see commitTaskWrite)
            content: raw,
            // The SAME carrier dir the AC-1001 judgment above resolved (hoisted, ⛔ not a second
            // `path.join` that could drift from it).
            goalDir,
          });
          if (rejection !== null) throw new Error(rejection);
        }
      } catch (validationErr) {
        // Rollback: restore prior content if it existed, or remove the new file. The AC-190 write-face
        // rejection above rides the SAME seam — it is only ever raised on a creation (`existingRaw ===
        // null`), so its rollback is exactly the "new file" arm: the task never lands on disk.
        if (existingRaw !== null) {
          fs.writeFileSync(taskFilePath, existingRaw, "utf8");
        } else {
          try { fs.rmSync(taskFilePath, { force: true }); } catch { /* ignore */ }
        }
        throw validationErr;
      }

      // M35: bidirectional relation sync -- only runs when `parent` was
      // actually part of this write() call (parentWriteRequested), never
      // as a side effect of some unrelated field write. All ids below are
      // already covered by the `lockIds` set acquired above.
      if (parentWriteRequested) {
        for (const oldParentId of oldParentIds) {
          if (parent && oldParentId === parent) continue; // already correctly parented there
          removeChildRef(oldParentId, id);
        }
        if (parent) {
          addChildRef(parent, id);
        }
      }

      // WRITE face: report what this call just wrote (the working tree), ⛔ not the merge target's
      // still-old status — a write that reports a value it did not produce is unreadable.
      return readDisk(id);
    });
    // Commit AFTER the lock is released (a git commit is not a file-lock concern; holding the
    // advisory lock across a git subprocess would serialize writers for no data-integrity gain).
    let committed: { committed: boolean; commit: string | null; status: string } | null = null;
    if (commit && result !== null) {
      const c = commitTaskWrite(id, "task_write", writeChangeKind);
      committed = { committed: c.committed, commit: c.commit, status: c.status };
      if (c.status === "failed") {
        // The disk write succeeded but the git commit (the dispatch-visibility half) genuinely
        // FAILED — never throw (the caller's write IS on disk), but surface on stderr so the failure
        // is observable, not silent (硬规则 3b). "not-in-git" (temp dirs) and "nothing" are expected
        // no-ops and deliberately do NOT log.
        console.error(
          `quay-native store: task_write "${id}" wrote to disk but the commit FAILED (committed=${c.committed}, propagated=${c.propagated})`
        );
      }
    }
    // ── the status TRANSITION event (gap-task-status-events-abi-writes-and-creation) ──────────────
    // Emitted AFTER the write AND after the commit, so `evidence.commit` names the commit the flip is
    // in — never "whatever HEAD was before it" (contract v1's ordering; the same order
    // ready-pool-check's setTaskStatus uses). Only a real transition emits: a creation
    // (`from:null`, `kind:"create"`) or a status change. A `--status todo` on a task already `todo`,
    // a body-only edit, a label write: no event (⛔ never a manufactured transition).
    emitAbiStatusEvent({ id, from: beforeStatus, to: afterStatus, written, committed, actorKind, correlationId, sessionId });
    return result;
  }

  /**
   * Append the v1 status event for a write() that changed a task's status. Pure observation:
   *   · it never throws and never fails the status write (the kernel writer is fail-open-but-visible,
   *     and anything this function computes is guarded here) — the record must not become a new gate;
   *   · it writes only inside a GIT WORK TREE, because the carrier lives at the workspace root
   *     (`<root>/.quay/task-status-events.jsonl`) and a repo-less store (unit-test temp dirs) has no
   *     workspace to record into. ⛔ NOT `path.dirname(tasksDir)`: for a bare temp tasksDir that is
   *     the system temp dir, and every test run would append to a shared `/tmp/.quay/` carrier.
   *   · `actor.id` is the SAME identity the commit subject carries (`resolveCommitActor()` →
   *     `cli:<pid>` / a driver's own `driver:<run-id>`), so the event and the commit it evidences can
   *     be joined on one string. `actor.kind` is what the front door declared (`cli` from the CLI,
   *     `mcp` from the Core MCP server); when the caller declares nothing the write is recorded as
   *     `unknown` — never guessed from a file path or a commit subject (硬规则 6/2).
   *   · `cause` carries only what the caller actually had: the ABI's `correlationId`/`sessionId`, or
   *     the session env (`CLAUDE_CODE_SESSION_ID`) when this process was spawned inside one. An
   *     absent key stays ABSENT — never an empty string dressed as a value.
   */
  function emitAbiStatusEvent(args: {
    id: string;
    from: string | null;
    to: string | null;
    written: string | null;
    committed: { committed: boolean; commit: string | null; status: string } | null;
    actorKind?: string;
    correlationId?: string;
    sessionId?: string;
  }): void {
    try {
      const { id, from, to, written, committed } = args;
      if (written === null || to === null) return; // nothing was written, or no status at all
      const created = from === null;
      if (!created && from === to) return; // not a transition
      const root = resolveGitRoot();
      if (root === null) return; // no workspace to record into (see this function's own note)
      const sha = committed !== null && committed.committed ? committed.commit : null;
      const sessionId = args.sessionId ?? process.env.CLAUDE_CODE_SESSION_ID;
      const cause: { correlationId?: string; sessionId?: string } = {};
      if (args.correlationId !== undefined && args.correlationId !== "") cause.correlationId = args.correlationId;
      if (sessionId !== undefined && sessionId !== "") cause.sessionId = sessionId;
      appendTaskStatusEvent(root, {
        taskId: id,
        from,
        to,
        kind: created ? "create" : edgeKindFor(from, to),
        actor: { kind: (args.actorKind ?? "unknown") as TaskStatusEventActorKind, id: resolveCommitActor() },
        evidence: {
          commit: sha,
          statusBlobSha: gitBlobSha(written),
          ...(sha === null
            ? {
                commitAbsentReason:
                  committed === null
                    ? "this write ran with commit:false (no commit was attempted)"
                    : committed.status === "not-in-git"
                      ? "the store's tasks dir is not inside a git work tree"
                      : committed.status === "nothing"
                        ? "the write was byte-identical to HEAD — nothing to commit"
                        : "the git commit FAILED (see stderr)",
              }
            : {}),
        },
        ...(Object.keys(cause).length > 0 ? { cause } : {}),
      });
    } catch (err) {
      // Observation must never fail the write it observes (人 2026-08-30: observation-must-not-
      // block-main-execution). The kernel writer already counts and logs its OWN failures; this
      // catch only covers the readings around it.
      console.error(
        `quay-native store: status-event emit failed for "${args.id}" (${err instanceof Error ? err.message : String(err)}) — the task write is NOT affected`
      );
    }
  }

  /**
   * task_delete (gap-abi-missing-commit-delete-dependson-primitives): remove a task file (unlink) +
   * the same branch-aware commit as write. Fail-closed on a missing id (a delete that removes nothing
   * must NOT read as success — 硬规则 3b, no silent no-op). Drops the task's parse-cache entry (its
   * advisory lock is released by withLock). Returns `{ id, ok, reason, committed, propagated }` —
   * `ok:false` with `reason:"missing"` is the not-found contract the MCP handler maps to isError.
   */
  function deleteTask(id: string, opts?: { commit?: boolean }): { id: string; ok: boolean; reason: string; committed: boolean; propagated: boolean } {
    const commit = opts?.commit !== false;
    const taskFilePath = filePathFor(id);
    if (!fs.existsSync(taskFilePath)) {
      return { id, ok: false, reason: "missing", committed: false, propagated: false };
    }
    return withLock(id, () => {
      // Re-check under the lock (the file may have vanished between the existsSync above and here).
      if (!fs.existsSync(taskFilePath)) {
        return { id, ok: false, reason: "missing", committed: false, propagated: false };
      }
      fs.rmSync(taskFilePath, { force: true });
      invalidateCache(id);
      let committed = false;
      let propagated = false;
      if (commit) {
        const c = commitTaskWrite(id, "task_delete");
        committed = c.committed;
        propagated = c.propagated;
        if (c.status === "failed") {
          // The file removal succeeded but the deletion commit genuinely FAILED — surface on stderr
          // (observable, not silent; 硬规则 3b). "not-in-git" / "nothing" are expected no-ops.
          console.error(
            `quay-native store: task_delete "${id}" removed the file but the deletion commit FAILED (committed=${c.committed}, propagated=${c.propagated})`
          );
        }
      }
      return { id, ok: true, reason: "deleted", committed, propagated };
    });
  }

  function appendNote(id: string, note: string): (Task & { updatedAt?: number }) | null {
    // appendNote's own read-modify-write goes through write()'s lock too,
    // but the read of current body must ALSO be inside the lock to avoid a
    // lost-update race between the read here and write()'s internal read.
    //
    // QN-015 scope note (deliberate, stated, not silently dropped): unlike
    // write(), appendNote() does NOT support expectedStatus / CAS. Its own
    // use case (appending a timestamped note to the body) does not naturally
    // have an "expected prior status" precondition the way a status-changing
    // write() does — a note is usually appendable regardless of the task's
    // current lifecycle stage. Extending the CAS guarantee here was evaluated
    // and explicitly deferred (G5): the TOCTOU race this task closes is
    // specifically the read-decide-write status-transition race (design §3
    // gate-check pattern), which appendNote() does not participate in.
    return withLock(id, () => {
      const raw = readRaw(id);
      if (raw === null) throw new Error(`no such task: ${id}`);
      const { frontmatter, body } = parse(raw);
      const stamp = new Date().toISOString();
      const newBody = `${body.trimEnd()}\n\n---\n_${stamp}_: ${note}\n`;
      const updated = { ...frontmatter };
      const finalRaw = serialize(updated, newBody);
      const noteFilePath = filePathFor(id);
      fs.writeFileSync(noteFilePath, finalRaw, "utf8");
      // Read-after-write correctness (same class as write()): drop any cached
      // parse for this id before the trailing get() re-reads it fresh.
      invalidateCache(id);
      // M89: post-write YAML validation (same discipline as write() above).
      try {
        validateWrittenYaml(noteFilePath, id, updated);
      } catch (validationErr) {
        // Rollback: restore prior content (appendNote() always modifies an
        // existing file — existingRaw is never null here).
        fs.writeFileSync(noteFilePath, raw, "utf8");
        throw validationErr;
      }
      return readDisk(id);
    });
  }

  /**
   * The four mandatory artifacts (design §2, §3) and the shape-aware judged predicate now live in
   * the ONE kernel judge — packages/quay/src/kernel/task-shape-artifacts.ts. The store no longer
   * carries a private copy of `artifactSections()` / `MIN_SECTION_CHARS`
   * (gap-ready-check-duplicated-algorithm-store-vs-ready-pool-check: it was written twice, here and
   * in plugin/scripts/ready-pool-check.ts, so a heading variant or content-floor change could land
   * on one judge only and the two would disagree on the SAME body). The QN-005 content floor and the
   * QN-030 boundary (this is a syntax/presence counter, never a claim verifier — see
   * test/gate-gameability.test.mjs before treating a future change here as a "fix") moved with it,
   * and `artifactsComplete()` is imported at the top of this file.
   */

  /**
   * gap-task-check-gates-blind-to-dependency-readiness (2026-12-14): the `depends_on` reading BOTH
   * gates in `check()` use — the SAME kernel judge the promotion gate calls
   * (`packages/quay/src/kernel/frontmatter.ts` `judgeDeps`, re-exported by
   * `plugin/scripts/driver-filters.ts`, which ready-pool-check's `depsReadinessFor`, slot-refill's
   * `depsReadyFor`, portfolio-choice's `findUnmetDependency` and it0-split-or-commit's
   * `DEP-DONE-IFF-DEPS` all reach). ⛔ Not a second predicate: a re-implementation here is exactly
   * the defect this closes.
   *
   * Status source is this store's own read face (`get(depId)?.status`), so the judgment is over the
   * tasks dir the store was opened on. A prerequisite that does not exist / cannot be parsed reads
   * `null` and `judgeDeps` maps it to `blocking` — FAIL-CLOSED: ⛔ a missing prerequisite is never
   * counted as done. `depends_on` absent (`null` on the view-model, 缺值 = 未查) and an explicitly
   * written `[]` both judge to `ready:true` with three empty sets: the absent-vs-empty distinction
   * lives on the READ face (硬规则 6), not in a fabricated blocker.
   */
  function depsReadinessForTask(t: Task): DepsReadiness {
    const depIds = Array.isArray(t.depends_on) ? t.depends_on : [];
    return judgeDeps(depIds, (depId) => readDisk(depId)?.status ?? null);
  }

  /**
   * `task check <id>` — asserts the author->ready and execute->done gates
   * (design §3). Returns a structured result; does not mutate status itself
   * (mutation is a separate `edit --status` call by the Skill/human).
   */
  function check(id: string): Record<string, unknown> {
    // The GATE judges the tree the work lives in (a worker's task worktree holds the AC ticks this
    // call is asserting; the merge target does not yet). ⛔ Not the published read face.
    const t = readDisk(id);
    if (!t) return { id, ok: false, reason: "not found" };

    // gap-abi-status-lifecycle-vocab-scattered-no-named-type: the disk-read
    // boundary coerces an out-of-vocab on-disk status to `todo` and flags it
    // `invalid-status` in extra.malformed (fail-closed at the parse boundary).
    // The gate must NOT treat that coerced `todo` as a genuine todo — otherwise
    // a stray `status: reddy` would pass author->ready. Recover the original
    // value for an actionable reason and fail closed with gate:"unknown" (the
    // pre-coercion contract that task-check/gate-correctness tests pin).
    const malformed = Array.isArray(t.extra?.malformed) ? (t.extra.malformed as string[]) : [];
    if (malformed.includes("invalid-status")) {
      const raw = readRaw(id);
      const rawStatus = raw !== null ? (parse(raw).frontmatter.status as string | undefined) : undefined;
      return { id, gate: "unknown", ok: false, reason: `unrecognized status ${rawStatus}` };
    }

    if (t.status === TASK_STATUS.TODO) {
      const gate = "author->ready";
      // Shape dispatch (ADR-001 re-landed; gap-the-dod-gate-encodes-a-retired-
      // task-shape): the required sections depend on the task's registered
      // shape. Contract (quay fast mode, `## Contract` for Plan) and finding
      // (meta-cc DIR, `## Finding` for Proposal) each have their own COMPLETE
      // contract — dispatch is not a waiver.
      const shape = detectShape(t.body);
      // The ONE shared judgment (kernel task-shape-artifacts.ts) — the same call
      // plugin/scripts/ready-pool-check.ts makes, so the two judges can never disagree.
      const judged = artifactsComplete(t.body, shape);
      const artifacts = judged.artifacts;
      const allArtifactsPresent = judged.complete;

      // AC5 (fail-closed): an unknown shape must never fall into a lenient
      // branch — otherwise "pick a template" becomes a new way to bypass the
      // gate. Every registered shape has a complete contract; a body that
      // matches none is refused.
      if (shape === "unknown") {
        return {
          id,
          gate,
          ok: false,
          shape,
          artifacts,
          reason:
            "unrecognized task shape (no ## Contract / ## Finding / ## Plan section) — unknown shapes fail closed; register the shape before it can pass",
        };
      }

      // Contract shape (AC4): the `## Contract` section must carry ALL six
      // keys (measure/band/invariant/invoke/control/resume) — stricter than a
      // prose Plan section, never looser. Failure names the missing key(s).
      const contractKeys =
        shape === "contract" ? contractKeysPresent(t.body) : undefined;
      if (shape === "contract" && allArtifactsPresent && contractKeys) {
        const missing = SHAPE_REGISTRY.contract.planKeys.filter(
          (k) => !contractKeys[k]
        );
        if (missing.length > 0) {
          return {
            id,
            gate,
            ok: false,
            shape,
            artifacts,
            contractKeys,
            reason: `## Contract section missing required key(s): ${missing.join(", ")}`,
          };
        }
      }

      // QN-005 phase 2: AC must be machine-checkable — require at least one
      // checkbox line in the AC section, even if all four headings +
      // minimum content are present. Distinct, specific failure reason so
      // the gate stays actionable (matches the existing missing-artifact
      // pattern).
      //
      // gap-both-gates-read-one-signal-so-done-costs-nothing (AC2, ADR-001
      // restored): CHECKED-STATE is deliberately NOT required here. ADR-001's
      // original design says checked-state belongs to `ready->done`, not
      // `todo->ready`: for a not-yet-started task the AC describes "what the
      // work must satisfy", which by definition cannot be checked yet.
      // Requiring all boxes checked at author->ready made `ready` mean
      // "already done" and — worse — made execute->done vacuous (both gates
      // read the same evidence, so passing the first auto-satisfied the
      // second; `done` cost nothing). The two gates now read DIFFERENT
      // evidence: author->ready reads the plan + AC presence/shape (>=1
      // checkbox); execute->done reads the DoD checked-state (plus AC
      // checked-state as the AC5 backstop). This REVERSES QN-019
      // (iteration 8) — see test/gate-checked-state.test.mjs, which was
      // updated to the new semantics.
      const acSection = sectionAfterHeading(t.body, ["AC", "Acceptance Criteria"]);
      const acCheckboxes = acSection.match(/- \[[ xX]\]/g) || [];
      const acChecked = acSection.match(/- \[[xX]\]/g) || [];
      const acHasCheckbox = acCheckboxes.length > 0;
      if (allArtifactsPresent && !acHasCheckbox) {
        return {
          id,
          gate,
          ok: false,
          shape,
          artifacts,
          ...(contractKeys ? { contractKeys } : {}),
          reason: "AC section has no checkboxes",
        };
      }
      const contractKeysOk =
        !contractKeys || Object.values(contractKeys).every(Boolean);
      // probe 2 (2026-12-12): the author->ready gate now reads the SAME self-touch declaration the
      // promotion gate reads. Precedence is deliberate: only a task that would otherwise PASS the
      // artifact/AC/contract checks reaches this block, so existing failure reasons keep their
      // meaning; a task that would pass is blocked with the promotion gate's own
      // `self-touch-missing-c8` code instead of a green verdict the pool immediately rejects.
      // Compound aggregates (`role: compound` frontmatter) and non-dispatchable labels
      // (`fixture`/`ac`) are exempt exactly as in ready-pool-check.
      let selfTouchBlock: Record<string, unknown> | null = null;
      if (allArtifactsPresent && acHasCheckbox && contractKeysOk) {
        const rawForRole = readRaw(id);
        const frontmatterRole = rawForRole
          ? (parse(rawForRole).frontmatter.role as string | undefined)
          : undefined;
        const nonDispatchable = isNonDispatchableLabels(
          Array.isArray(t.labels) ? t.labels : []
        );
        if (!nonDispatchable) {
          const selfTouch = selfTouchCheck(t.body, id, frontmatterRole ?? null);
          if (!selfTouch.compound && !selfTouch.ok) {
            selfTouchBlock = {
              id,
              gate,
              ok: false,
              shape,
              artifacts,
              acTotal: acCheckboxes.length,
              acChecked: acChecked.length,
              ...(contractKeys ? { contractKeys } : {}),
              selfTouch,
              reason:
                selfTouchFailure(t.body, id, frontmatterRole ?? null) ??
                "self-touch-missing-c8",
            };
          }
        }
      }
      if (selfTouchBlock) return selfTouchBlock;
      // probe 2's sibling (gap-task-check-gates-blind-to-dependency-readiness, 2026-12-14): the
      // author->ready gate now reads the SAME `depends_on` edge the promotion gate reads. This is
      // the SELF-TOUCH shape one dimension over — before this block the product gate returned a
      // green verdict for a task whose prerequisite was still `todo`, while
      // `ready-pool-check --targeted` returned `depsReady:false` + `blockingDeps:[…]` for that SAME
      // task on the SAME day. Precedence matches probe 2's: only a task that would otherwise PASS
      // reaches this block, so every earlier failure reason keeps its meaning; a would-be PASS is
      // refused naming the blocking prerequisites instead of printing "eligible to move to ready".
      // Reuses `judgeDeps` — the pool's own judge — never a `=== "done"` re-spelling (does a
      // superseded prerequisite block? the pool says no; so does this gate, via the same call).
      const deps = depsReadinessForTask(t);
      if (allArtifactsPresent && acHasCheckbox && contractKeysOk && !deps.ready) {
        return {
          id,
          gate,
          ok: false,
          shape,
          artifacts,
          acTotal: acCheckboxes.length,
          acChecked: acChecked.length,
          ...(contractKeys ? { contractKeys } : {}),
          depsReady: deps.ready,
          doneDeps: deps.doneDeps,
          supersededDeps: deps.supersededDeps,
          blockingDeps: deps.blockingDeps,
          reason:
            `${deps.blockingDeps.length} depends_on prerequisite(s) not satisfied: ` +
            deps.blockingDeps
              .map((depId) => `${depId} (status: ${readDisk(depId)?.status ?? "missing"})`)
              .join(", ") +
            " — a task may not become ready while a LIVE prerequisite is not done/superseded",
        };
      }
      const ok = allArtifactsPresent && acHasCheckbox && contractKeysOk;
      return {
        id,
        gate,
        ok,
        shape,
        artifacts,
        acTotal: acCheckboxes.length,
        acChecked: acChecked.length,
        ...(contractKeys ? { contractKeys } : {}),
        depsReady: deps.ready,
        doneDeps: deps.doneDeps,
        supersededDeps: deps.supersededDeps,
        blockingDeps: deps.blockingDeps,
        reason: ok
          ? "all required artifacts present; eligible to move to ready"
          : "missing artifacts: " +
            Object.entries(artifacts)
              .filter(([, v]) => !v)
              .map(([k]) => k)
              .join(", "),
      };
    }
    if (t.status === TASK_STATUS.READY) {
      // execute->done gate (gap-both-gates-read-one-signal-so-done-costs-
      // nothing, AC7b): reads the DoD CHECKED-STATE as the completion
      // evidence. The two gates now read DIFFERENT evidence — author->ready
      // reads the plan + AC presence/shape (checked-state NOT required), and
      // execute->done reads the DoD checkboxes. Previously BOTH gates read
      // the AC checkboxes, so any task legally reaching `ready` (AC all
      // checked) auto-satisfied execute->done and `done` cost nothing.
      //
      // AC checked-state is STILL required here (AC5 backstop: "ready too
      // strict" must not be traded for "done too loose"). So execute->done =
      // AC all checked AND DoD all checked AND (compound) all children done.
      //
      // A DoD section with NO machine-checkable checkboxes is treated as
      // satisfied (vacuously true): the gate is a syntax counter, not a
      // semantic verifier (QN-030 permanent boundary, AC8) — it cannot
      // evaluate prose-only completion claims, so it does not block on them.
      // A DoD WITH checkboxes requires every box checked.
      const acSection = sectionAfterHeading(t.body, ["AC", "Acceptance Criteria"]);
      const acCheckboxes = acSection.match(/- \[[ xX]\]/g) || [];
      const acChecked = acSection.match(/- \[[xX]\]/g) || [];
      const acOk = acCheckboxes.length > 0 && acChecked.length === acCheckboxes.length;

      const dodSection = sectionAfterHeading(t.body, ["DoD", "Definition of Done"]);
      const dodCheckboxes = dodSection.match(/- \[[ xX]\]/g) || [];
      const dodChecked = dodSection.match(/- \[[xX]\]/g) || [];
      const dodOk =
        dodCheckboxes.length === 0 || dodChecked.length === dodCheckboxes.length;

      // QN-012: for a compound (epic) task, the execute->done gate must ALSO
      // require every child to already be `done` — a compound task's own
      // AC/DoD checkboxes do not mechanically encode "and all children
      // finished," so without this, a checkbox-complete epic could flip to
      // `done` while a child was still `todo`/`ready`. Primitive tasks
      // (children.length === 0) are unaffected: childrenStatus is `[]` and
      // `.every(...)` over an empty array is vacuously true.
      const kids = childrenStatus(t);
      const childrenOk = kids.every((c) => c.status === TASK_STATUS.DONE);
      // execute->done reads the SAME `depends_on` edge as author->ready and as the promotion gate
      // (gap-task-check-gates-blind-to-dependency-readiness AC3, 2026-12-14). Before this, the one
      // thing stopping a checkbox-complete task with a LIVE `todo` prerequisite from being flipped
      // `done` was the static checker `it0-split-or-commit-check.ts`'s `DEP-DONE-IFF-DEPS` — i.e.
      // NOT this gate: `task check` printed "all AC and DoD checkboxes checked; eligible to move to
      // done". `judgeDeps` is the same call that rule makes, so a `superseded` prerequisite does not
      // block here either (it is retired, not satisfied) and an unreadable/missing one still does
      // (fail-closed — ⛔ never counted as done).
      const deps = depsReadinessForTask(t);
      const ok = acOk && dodOk && childrenOk && deps.ready;
      const badChildren = kids.filter((c) => c.status !== TASK_STATUS.DONE);
      let reason;
      if (!acOk) {
        reason = `${acChecked.length}/${acCheckboxes.length} AC checkboxes checked`;
      } else if (!dodOk) {
        reason = `${dodChecked.length}/${dodCheckboxes.length} DoD checkboxes checked`;
      } else if (!childrenOk) {
        reason =
          "AC and DoD checkboxes complete, but not all children are done: " +
          badChildren.map((c) => `${c.id} (${c.status})`).join(", ");
      } else if (!deps.ready) {
        reason =
          `AC and DoD checkboxes complete, but ${deps.blockingDeps.length} depends_on prerequisite(s) still not done: ` +
          deps.blockingDeps
            .map((depId) => `${depId} (status: ${readDisk(depId)?.status ?? "missing"})`)
            .join(", ") +
          " — a task may not move to done while a LIVE prerequisite is not done/superseded";
      } else {
        reason = "all AC and DoD checkboxes checked; eligible to move to done";
      }
      const result: Record<string, unknown> = {
        id,
        gate: "execute->done",
        ok,
        acTotal: acCheckboxes.length,
        acChecked: acChecked.length,
        dodTotal: dodCheckboxes.length,
        dodChecked: dodChecked.length,
        depsReady: deps.ready,
        doneDeps: deps.doneDeps,
        supersededDeps: deps.supersededDeps,
        blockingDeps: deps.blockingDeps,
        reason,
      };
      if (t.role === "compound") result.childrenStatus = kids;
      return result;
    }
    if (t.status === TASK_STATUS.DONE) {
      // QN-012: a `done` compound (epic) task's gate check must actually
      // re-verify that its children are still `done`, rather than
      // unconditionally rubber-stamping `ok: true` — closing the gap named
      // in iteration 5's independent audit (Claim 5): a `done` epic whose
      // child was later reverted would previously still report
      // `ok: true, reason: "terminal"` with zero cross-check. Primitive
      // tasks (children.length === 0) are unaffected: childrenStatus is `[]`
      // and `.every(...)` over an empty array is vacuously true, so this
      // branch degrades to the original unconditional behavior for leaves.
      const kids = childrenStatus(t);
      const childrenOk = kids.every((c) => c.status === TASK_STATUS.DONE);
      if (t.role === "compound" && !childrenOk) {
        const badChildren = kids.filter((c) => c.status !== TASK_STATUS.DONE);
        return {
          id,
          gate: "none",
          ok: false,
          reason:
            "compound task marked done, but not all children are done: " +
            badChildren.map((c) => `${c.id} (${c.status})`).join(", "),
          childrenStatus: kids,
        };
      }
      const result: Record<string, unknown> = { id, gate: "none", ok: true, reason: "terminal" };
      if (t.role === "compound") result.childrenStatus = kids;
      return result;
    }
    if (t.status === TASK_STATUS.NEEDS_HUMAN) {
      return { id, gate: "none", ok: false, reason: "soft stop; human action required" };
    }
    return { id, gate: "unknown", ok: false, reason: `unrecognized status ${t.status}` };
  }

  return {
    list,
    listWithMalformed,
    queryPage,
    get,
    write,
    delete: deleteTask,
    appendNote,
    check,
    artifactSections,
    childrenStatus,
    detectShape,
    contractKeysPresent,
  };
}

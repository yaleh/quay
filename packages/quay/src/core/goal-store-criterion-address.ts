// quay Core: the criterion ADDRESS derivation family — WHICH TREE a goal criterion runs in, and
// WHICH CARRIER it reads there.
//
// Extracted verbatim from `./goal-store.ts` (tasks/gap-routine-architecture-analysis-god-function-
// creategoalstore). Every criterion-running entry point (the gate, I5 `checkAchievedFailing`, the
// frozen rotation) asks the same two questions — "where is this AC's cwd?" and "which tree was that
// verdict obtained on?" — and the answers must be ONE derivation (hard rule 5b). Re-exported from
// `core/goal-store.ts`, so every historical importer keeps its path.
//
// The CARRIER half (`carrierRefsOf` / `carrierRefsByGoal`, bottom of this file) belongs here for the
// same reason: a criterion that runs in the goal worktree but opens a `.quay/` carrier is asking two
// halves of one question, and gitignored carriers do not travel with a `git worktree add`.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { goalBranchRefExists } from "./branch-model.ts";
import { resolveWorktreeNamespace } from "./worktree-namespace.ts";
import { isGoalId } from "./goal-store-types.ts";

// ── WHICH TREE a goal verdict was obtained on (SPEC-goal-branch-2026-10-03 §7 辛 / §9.2-2, 硬规则 4c) ─
// §7 辛 ("至少 1 个 live-probe AC 的 pass GateEvent 早于其 goal 的并入提交，且该次求值的 cwd 是预览
// worktree，不是主检出") is unjudgeable while a goal GateEvent names no cwd: measured 2026-10-03, the
// `AC-272` event carried only `id/item_id/gate/actor/verdict/timestamp/payload.reason` — the "which
// tree" reading does not survive the carrier (硬规则 4c). EVERY writer of a `gate:"goal"` event now
// records this fragment; ⛔ without a value in the CARRIER, the reading is only assumed.

/** `git rev-parse HEAD^{tree}` at `cwd`, or null when it cannot be read (not a git work tree, or no
 *  HEAD yet). ⛔ null is a VALUE meaning "the tree could not be read" — never an omitted field
 *  (硬规则 3/3b: an absent `treeSha` would be indistinguishable from a pre-change event). */
export function gitTreeSha(cwd: string): string | null {
  const r = spawnSync("git", ["-C", cwd, "rev-parse", "HEAD^{tree}"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.status !== 0 || typeof r.stdout !== "string") return null;
  const sha = r.stdout.trim();
  return sha === "" ? null : sha;
}

/** The payload fragment naming WHERE a goal criterion was evaluated — the quantity §7 辛 reads to
 *  tell a preview-worktree pass from a main-checkout one. `evaluationRoot` is the criterion cwd's
 *  **realpath**: ⛔ the unresolved path is not recorded, because this host's `/home/yale` is a symlink
 *  to `/data/home/yale` and an unresolved reading would make the preview worktree and the main
 *  checkout indistinguishable by string comparison. `treeSha` is the tree at that root (null when
 *  unreadable). */
export function evaluationContext(root: string): { evaluationRoot: string; treeSha: string | null } {
  let evaluationRoot = root;
  try {
    evaluationRoot = fs.realpathSync(root);
  } catch {
    // A missing/unresolvable root keeps the given path; `treeSha: null` still marks it unreadable
    // rather than dropping the field (硬规则 3/3b — "could not read" must have its own value).
  }
  return { evaluationRoot, treeSha: gitTreeSha(evaluationRoot) };
}

// MOVED to `./fs-path.ts` (tasks/gap-routine-semantic-dedup-scan-normalize-path-triple): the same
// "realpath, else resolve" concept was written out three times across both surfaces; it now has ONE
// dependency-free home that Core AND the kernel can import. Re-exported here so every historical
// importer (`goal-store.ts` → `driver-runtime.ts` / `goal-preview.ts` / `goal-driver.ts`) keeps its
// path (⛔ a re-export, not a copy — hard rule 5b).
export { realpathOrSelf } from "./fs-path.ts";

// ── WHICH TREE a BRANCH-MODE goal's criteria run on (SPEC-goal-branch-2026-10-03 §5 B1, ruling ⑩) ─
//
// THE DEFECT (B1): a criterion's cwd was unconditionally the MAIN checkout's git root. The main
// checkout follows `develop`, while a branch-mode goal's code lives only on `goal/<id>` until it is
// merged. A pre-merge AC whose criterion reads a goal-branch file therefore could never pass ⇒ the
// goal could never reach `achieved` ⇒ §4.7's merge never triggers ⇒ **deadlock, not delay**. The I5
// sweep (checkAchievedFailing) had the same cwd, so it re-ran ALREADY-ACHIEVED criteria on the main
// checkout, reported them all as achieved-but-failing, and filed a batch of phantom gaps.
//
// THE FIX: one DETACHED criterion worktree per branch-mode goal (`goal-driver` owns its lifecycle —
// create / refresh / delete, ruling ㉒), and the criterion cwd is chosen per AC from the AC's GOAL:
// branch-mode ∧ `goal/<id>` still exists ⇒ the worktree; anything else ⇒ the main root (which is
// also what a MERGED goal falls back to, §4.2: branch gone ⇒ back to the main checkout).
// ⛔ The worktree is DETACHED, never a checkout of `goal/<id>` itself — a branch checked out in a
// second worktree cannot be pushed to (`git push . <sha>:refs/heads/goal/<id>` is refused for the
// checked-out branch), which would break the goal branch's own fast-forward.
// ⛔ The path is DERIVED from the config-resolved worktree namespace (`loop.worktree_root`), never
// from a hardcoded `quay-worktrees` segment (worktree-namespace.ts is the ONE resolution).

/** Directory-name prefix of a goal's criterion worktree inside the worktree namespace:
 *  `<namespace>/goal-<GOAL-NNN>`. Sibling of the task worktrees, in the SAME resolved namespace. */
export const GOAL_CRITERION_WORKTREE_PREFIX = "goal-";

/** The criterion worktree path for `goalId` — derived, ⛔ never stored (hard rule 4b: the branch name
 *  and its worktree are both functions of the goal id + the workspace's worktree namespace). */
export function goalCriterionWorktreeDir(root: string, goalId: string): string {
  return path.join(resolveWorktreeNamespace(root).dir, `${GOAL_CRITERION_WORKTREE_PREFIX}${goalId}`);
}

/** Where an AC's criterion ran: `goal-worktree` (branch-mode goal, branch still present) or `main`
 *  (everything else — incl. a branch-mode goal whose branch is already merged/discarded). */
export type CriterionRootSource = "main" | "goal-worktree";

export interface CriterionRoot {
  cwd: string;
  source: CriterionRootSource;
}

/** Resolve ONE goal's criterion root. `mainRoot` is the main checkout's git root (⛔ the caller
 *  already resolved it robustly; this never re-derives it with `path.dirname`). */
export function resolveCriterionRoot(
  mainRoot: string,
  goal: { id?: unknown; branch?: unknown } | null | undefined,
): CriterionRoot {
  const id = typeof goal?.id === "string" ? goal.id : "";
  if (goal?.branch !== true || !isGoalId(id)) return { cwd: mainRoot, source: "main" };
  // Branch gone (merged per §4.7, or discarded per §4.2) ⇒ the goal's code is on the main checkout
  // again. ⛔ Derived from git, never from a stored flag: after an external `git branch -D` the
  // stored bit would still say `true` while the reading must already be the main root.
  if (!goalBranchRefExists(mainRoot, id)) return { cwd: mainRoot, source: "main" };
  return { cwd: goalCriterionWorktreeDir(mainRoot, id), source: "goal-worktree" };
}

/** Per-GOAL resolution map for a whole listing — one `git` probe per GOAL, not one per AC (the sweep
 *  and I5 walk every achieved AC, and a per-AC probe would spawn a process per record). */
export function buildCriterionRoots(
  mainRoot: string,
  goals: Array<Record<string, unknown>>,
): Map<string, CriterionRoot> {
  const byGoal = new Map<string, CriterionRoot>();
  for (const g of goals) {
    const id = String(g.id ?? "");
    if (!isGoalId(id)) continue;
    byGoal.set(id, resolveCriterionRoot(mainRoot, g as { id?: unknown; branch?: unknown }));
  }
  return byGoal;
}

/** The criterion cwd for one AC row, given its goal's resolved root (absent goal id / unknown goal
 *  ⇒ the main root — the same tree today's behaviour used). */
export function criterionCwdFor(
  mainRoot: string,
  byGoal: Map<string, CriterionRoot>,
  ac: { goal?: unknown },
): string {
  const gid = typeof ac.goal === "string" ? ac.goal : "";
  return byGoal.get(gid)?.cwd ?? mainRoot;
}

// ── WHICH CARRIER a criterion reads — the other half of the same address ──────────────────────────
//
// A criterion needs TWO addresses, and only one of them was derived here: the TREE it runs in (above)
// and the CARRIER it opens. `.quay/` is gitignored, so a criterion worktree — a bare
// `git worktree add` — carries none of it, and an AC whose criterion opens `.quay/gate-events.jsonl`
// reads ENOENT **at the very root the gate judges it in**, forever. That is not a delay: nothing
// re-judges an already-`achieved` AC on a root where its carrier appeared (measured 2026-12-31:
// AC-1110, 4 of 4 in-scope achieved ACs of GOAL-927 un-evaluable, AC-1069/AC-1072/AC-1110 on
// `.quay/gate-events.jsonl`, AC-1114 on `.quay/goal-round.jsonl`).
// The tree half and the carrier half must come from ONE derivation (hard rule 5b) — otherwise
// "where does it run" and "what does it read" drift the moment either moves. The driver that owns the
// criterion worktree (`goal-driver`) links exactly this population into it
// (`goal-preview.ts` `linkCriterionCarriers`), so the population and the materialization cannot
// disagree about which names matter.

/** The `.quay/<name>.<ext>` paths a criterion NAMES. The pattern is AC-1110's own
 *  (`/\.quay\/[A-Za-z0-9_.-]+\.[A-Za-z0-9]+/g`) — the record that judges this mechanism — so the
 *  driver materializes exactly the population the judge measures, ⛔ not a wider guess. */
export const CRITERION_CARRIER_REF_RE = /\.quay\/[A-Za-z0-9_.-]+\.[A-Za-z0-9]+/g;

/**
 * The carrier refs named anywhere in a record's STRING fields — deduped, sorted, ⛔ never a single
 * field. The field list is DISCOVERED from the record rather than enumerated here: a criterion names
 * its carrier in `criterion`, but `expect` / `origin` / `title` routinely name the same path, and
 * AC-1110's own population rule scans the whole record. Enumerating fields would silently drop the
 * carriers a reader stated in prose (硬规则 5b's mirror image: one declaration, one scan).
 *
 * ⛔ Nested plain objects are NOT walked: a `.quay/…` string inside structured payload data is not a
 * read path of the criterion, and walking it would materialize carriers nobody opens.
 */
export function carrierRefsOf(record: Record<string, unknown> | null | undefined): string[] {
  const out = new Set<string>();
  const eat = (v: unknown): void => {
    if (typeof v === "string") {
      for (const m of v.matchAll(CRITERION_CARRIER_REF_RE)) out.add(m[0]);
      return;
    }
    if (Array.isArray(v)) for (const x of v) eat(x);
  };
  if (record) for (const v of Object.values(record)) eat(v);
  return [...out].sort();
}

/** The carrier population of a whole listing, per owning GOAL: `carrierRefsOf` over every **AC**
 *  record, grouped by the AC's `goal`. GOAL records are excluded on purpose — a goal's prose talks
 *  ABOUT criteria (its `## 退出条件` names AC ids and carriers they use), and those are the ACs' own
 *  declarations, already collected from the records that own them (⛔ a second derivation). */
export function carrierRefsByGoal(
  records: ReadonlyArray<Record<string, unknown>>,
): Map<string, string[]> {
  const byGoal = new Map<string, Set<string>>();
  for (const r of records) {
    const id = typeof r.id === "string" ? r.id : "";
    const gid = typeof r.goal === "string" ? r.goal : "";
    if (!id.startsWith("AC-") || gid === "") continue;
    const refs = carrierRefsOf(r);
    if (refs.length === 0) continue;
    const acc = byGoal.get(gid) ?? new Set<string>();
    for (const ref of refs) acc.add(ref);
    byGoal.set(gid, acc);
  }
  return new Map([...byGoal].map(([gid, set]) => [gid, [...set].sort()]));
}

// quay Core: the goal store's SUPERSEDE MIRROR — the two halves of the supersede relation applied
// to the OTHER record of the relation, and the shared read-modify-write that reaches it.
//
// Extracted from `createGoalStore`'s closure by the same disposition the god-function ratchet makes
// checkable (tasks/gap-routine-architecture-analysis-god-function-creategoalstore): the factory is a
// composition of modules, and a sub-surface ADDED to it moves to one of them. This surface is the one
// gap-goal-supersede-mirror-and-gate-population added (`flipGoal` → `flipRecord`, the criterion
// DISPOSAL half, the successor-side DECLARATION half, and the retirement half of a declaration).
//
// THE RELATION IS ONE FACT WITH TWO SIDES, and every function here exists because a previous
// implementation wrote only one side:
//   · `supersedes: [old]`    — a declaration FROM the successor; the DISPOSAL half retires `old`.
//   · `superseded-by: [new]` — the retirement of THIS record; the DECLARATION half writes the
//                              reciprocal `supersedes` onto `new` (⛔ never `new`'s status).
// A record carrying `superseded-by` without `status: superseded` was the defect shape: declared
// replaced, still gated as if it stood (AC-1057 collected 3 gate events AFTER its declaration;
// AC-1042 needed the hand commit 60901fbdc purely to move the status).
//
// ⛔ THE BOUNDARY THAT IS DELIBERATE, NOT AN OVERSIGHT: a declaration from a record NOT in force
// (`draft`) disposes nothing. The meta-driver's proposal surface writes drafts and depends on
// "a proposal is a declaration, not a disposition" (`meta-driver.ts` `supersedes` doc).
//
// ⛔ NOTHING here imports `goal-store.ts` back: this module is composed BY the factory, and the one
// primitive both sides need (`discardGoalBranchNow`) is defined here and handed OUT, so the store's
// write path and `flipRecord` share a single call site of `discardGoalBranch`.

import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, serializeFrontmatter, fileNameForId } from "./frontmatter-store-base.ts";
import { commitKindFile, resolveGitRoot } from "./store-commit.ts";
import { discardGoalBranch, goalBranchName, goalBranchTip } from "./branch-model.ts";
import type { GoalFrontmatter } from "./goal-store-types.ts";

export interface GoalSupersedeDeps {
  goalDir: string;
}

export function createGoalSupersedeMirror(d: GoalSupersedeDeps) {
  const { goalDir } = d;

  /** The ONE call site of `discardGoalBranch` (SPEC-goal-branch §4.2): delete a discarded goal's
   *  branch and surface a failed delete (硬规则 3b — a statusLog that claims a rescued tip must not
   *  coexist with a branch that is still there). `tipSha === null` (non-branch goal / already gone)
   *  is a normal no-op and deliberately does not log. */
  function discardGoalBranchNow(root: string, id: string): void {
    const del = discardGoalBranch(root, id);
    if (!del.removed && del.tipSha !== null) {
      console.error(`goal-store: ${id} was discarded but its branch was NOT deleted — ${del.detail}`);
    }
  }


  /** Direct read-modify-write of ANOTHER RECORD's file (inside the WRITING record's write lock).
   *
   *  ⛔ NOT goal-only — and the name used to say it was (`flipGoal`). The supersede relation is ONE
   *  relation whose OLD side may be either kind of record; the goal-only name was the mental model
   *  that left a CRITERION's declared supersede with no application path on any status, so a retired
   *  AC needed a second hand write and stayed in the gate population until that write landed
   *  (gap-goal-supersede-mirror-and-gate-population; AC-1057: 3 gate events after its declaration).
   *
   *  Returns `false` when the named record does not exist (⛔ never a silent no-op disguised as one:
   *  the caller decides whether absence is legitimate and says so on stderr). */
  function flipRecord(
    oldId: string,
    patch: { status: string; supersededBy?: string[]; provenance?: { actor: string; reason: string } },
  ): boolean {
    const file = fileNameForId(goalDir, oldId);
    if (!file) return false;
    const p = path.join(goalDir, file);
    const { frontmatter, body } = parseFrontmatter(fs.readFileSync(p, "utf8"));
    const fm = frontmatter as GoalFrontmatter;
    const prevStatus = String(fm.status ?? "");
    const prevSupersededBy = Array.isArray(fm["superseded-by"]) ? (fm["superseded-by"] as unknown[]).map(String) : [];
    const nextSupersededBy = patch.supersededBy !== undefined ? patch.supersededBy : prevSupersededBy;
    // Idempotence: a repeated mirror application must not re-commit an unchanged record (the mirror
    // fires on EVERY in-force write of the declaring record, so a re-write would otherwise append a
    // commit per write — log noise that hides real changes).
    if (prevStatus === patch.status && nextSupersededBy.join("\u0000") === prevSupersededBy.join("\u0000")) return true;
    fm.status = patch.status;
    if (patch.supersededBy !== undefined) fm["superseded-by"] = patch.supersededBy;
    // Provenance for a status this path CHANGED. A supersede applied sideways (by another record's
    // write) is otherwise invisible on the carrier: the old record would show `status: superseded`
    // with no entry saying who retired it or why (hard rule 9 — a rule whose observance leaves no
    // trace can only be kept by memory). The goal path passes no provenance and its bytes stay
    // identical.
    if (patch.provenance !== undefined && prevStatus !== patch.status) {
      const prior = Array.isArray(fm.statusLog) ? fm.statusLog : [];
      fm.statusLog = [...prior, {
        at: new Date().toISOString(),
        from: prevStatus,
        to: patch.status,
        actor: patch.provenance.actor,
        reason: patch.provenance.reason,
      }];
    }
    // SPEC-goal-branch §4.2 — the supersedes/disposeOld path reaches `superseded` WITHOUT going
    // through write(), so it must record + discard here too, or a branch-mode goal disposed by a
    // successor would leave an orphan branch and an empty statusLog (the AC-326 defect shape).
    // Reads the tip BEFORE the deletion, exactly like write(); only fires when the goal is
    // branch-mode (⛔ no new statusLog entries for ordinary goals — this path never wrote one).
    const root = fm.branch === true ? resolveGitRoot(goalDir) : null;
    let discardTipSha: string | null = null;
    if (root !== null && (patch.status === "superseded" || patch.status === "retired")) {
      discardTipSha = goalBranchTip(root, oldId);
      if (discardTipSha !== null) {
        const prior = Array.isArray(fm.statusLog) ? fm.statusLog : [];
        fm.statusLog = [...prior, {
          at: new Date().toISOString(),
          from: prevStatus,
          to: patch.status,
          actor: "goal-store",
          reason: `discarded branch ${goalBranchName(oldId)} tip ${discardTipSha}`,
        }];
      }
    }
    fs.writeFileSync(p, serializeFrontmatter(fm, body), "utf8");
    // COMMIT-AFTER-WRITE (gap-meta-commitgoalfile; now via the shared wrapper `commitKindFile`):
    // the goal store is the SOURCE of goal writes, so the commit lives HERE. `propagate` defaults
    // "none" — a goal write rides the branch it lands on (a worktree write is carried into develop by
    // that task's fan-in ff). A NEW goal that must be pool-visible passes propagate "develop" (SPEC §2.2).
    const action = prevStatus === patch.status
      ? "field:superseded-by"
      : `status ${prevStatus}→${patch.status}`;
    const outcome = commitKindFile(goalDir, file, oldId, action, "goals");
    if (outcome === "failed") {
      // The disk write succeeded but the git commit genuinely FAILED — never throw (the write IS on
      // disk), but surface on stderr so the failure is observable, not silent (硬规则 3b).
      // "unchanged"/"not-in-git" are expected no-ops and deliberately do NOT log.
      console.error(`goal-store: commit of "${oldId}" failed — the file was written to disk but is not on any branch's history`);
    }
    if (root !== null && discardTipSha !== null) discardGoalBranchNow(root, oldId);
    return true;
  }

  /** The DECLARATION half of a supersede seen from the RETIRING record's side: when a record is
   *  written with `superseded-by: [new]`, the successor is the other half of the same relation and
   *  the carrier should say so. Records `thisId` in the successor's `supersedes` (union, ⛔ never a
   *  replacement — an existing declaration list is not ours to truncate) and ⛔ changes NO status:
   *  declaring a relation is not a disposition of the named record.
   *
   *  Returns `false` when the named successor has no record (the caller reports it; a declaration
   *  that points at nothing is a broken link on the carrier, not a silent success). */
  function declareSupersedesOn(successorId: string, thisId: string): boolean {
    const file = fileNameForId(goalDir, successorId);
    if (!file) return false;
    const p = path.join(goalDir, file);
    const { frontmatter, body } = parseFrontmatter(fs.readFileSync(p, "utf8"));
    const fm = frontmatter as GoalFrontmatter;
    const prior = Array.isArray(fm.supersedes) ? (fm.supersedes as unknown[]).map(String) : [];
    if (prior.includes(thisId)) return true;
    fm.supersedes = [...prior, thisId];
    fs.writeFileSync(p, serializeFrontmatter(fm, body), "utf8");
    const outcome = commitKindFile(goalDir, file, successorId, "field:supersedes", "goals");
    if (outcome === "failed") {
      console.error(`goal-store: commit of "${successorId}" failed — the file was written to disk but is not on any branch's history`);
    }
    return true;
  }

  /** The RETIREMENT half of a supersede: `superseded-by: [new]` and `status: superseded` are two
   *  halves of ONE fact, so writing the field on a CRITERION sets the status in the SAME write.
   *  Until this existed, a record declared replaced went on being gated as if it still stood, and the
   *  flip stayed a second hand write (AC-1057: 3 gate events AFTER its declaration; AC-1042 needed
   *  commit 60901fbdc purely to move the status). One declaration ⇒ one write.
   *
   *  An EXPLICIT `status` that contradicts the declaration is REFUSED, not silently resolved: the
   *  store's own discipline is "refusing beats silently dropping" (see the `criterion`-on-GOAL
   *  refusal in `write()`), and picking a winner here would make two contradictory statements on the
   *  carrier read as one coherent write (hard rule 3b).
   *
   *  GOAL records keep their existing semantics: a goal's `superseded-by` is written by the I1′
   *  disposal path itself (`flipRecord`), never as a caller's declaration. */
  function resolveDeclaredRetirementStatus(o: {
    id: string;
    isGoalRecord: boolean;
    supersededBy: string[] | undefined;
    requestedStatus: string | undefined;
    storedStatus: string | undefined;
  }): string {
    let nextStatus = o.requestedStatus ?? o.storedStatus ?? "draft";
    if (!o.isGoalRecord && Array.isArray(o.supersededBy) && o.supersededBy.length > 0) {
      if (o.requestedStatus !== undefined && o.requestedStatus !== "superseded") {
        throw new Error(
          `${o.id}: \`superseded-by: [${o.supersededBy.join(", ")}]\` declares this record REPLACED, but the same write asks for ` +
            `status '${o.requestedStatus}' — the two halves of one relation cannot disagree (refusing rather than silently choosing one)`,
        );
      }
      nextStatus = "superseded";
    }
    return nextStatus;
  }

  /** The DISPOSAL half of a supersede, for a CRITERION. For a GOAL the application lives in
   *  `write()`'s I1′ block and fires on ACTIVATION. A CRITERION had NO application path on ANY
   *  status — the `--supersedes` CLI comment called that boundary structural ("flipping it stays a
   *  human action") — so a replacement AC could declare the relation while the replaced AC kept its
   *  status, its gate-population slot and its promise (AC-1042 needed a second write, AC-1057 was
   *  gated 3 more times after declaring).
   *
   *  The trigger is the SAME one the goal path uses: the declaration becomes OPERATIVE only when the
   *  declaring record is IN FORCE (`active` / `achieved`). A `draft` proposal stays
   *  DECLARATION-ONLY — that boundary belongs to the meta-driver's proposal surface (a proposal is
   *  not a disposition: `meta-driver.ts` `supersedes` doc), and this function must not remove it.
   *
   *  Targets are read from the write's MERGED view (`supersedes` param ?? the stored field), so a
   *  criterion that declared the relation at birth and is activated later still disposes it. */
  function disposeDeclaredSupersedes(o: {
    id: string;
    status: string;
    supersedes: string[] | undefined;
    storedSupersedes: unknown;
    actor: string | undefined;
  }): void {
    if (o.status !== "active" && o.status !== "achieved") return;
    const declared = Array.isArray(o.supersedes)
      ? o.supersedes
      : (Array.isArray(o.storedSupersedes) ? (o.storedSupersedes as unknown[]) : []);
    for (const oldId of declared.map(String).filter((t) => t.trim() !== "" && t !== o.id)) {
      const applied = flipRecord(oldId, {
        status: "superseded",
        supersededBy: [o.id],
        provenance: {
          actor: o.actor ?? "goal-cli",
          reason: `supersede mirror: ${o.id} is in force (${o.status}) and declares supersedes: [${oldId}]`,
        },
      });
      if (!applied) {
        // A declaration that points at no record is a BROKEN LINK on the carrier, not a silent
        // success (hard rule 3b) — but it must not fail a write that is otherwise valid.
        console.error(`goal-store: ${o.id} declares supersedes: [${oldId}] but no record ${oldId} exists — nothing was flipped`);
      }
    }
  }

  /** The RETIRING record's `superseded-by` reaches its SUCCESSOR — the other side of the same one
   *  relation. The record says "I am replaced by [new]"; the successor should say "I replace this
   *  one", or the carrier holds a ONE-WAY declaration and every reader that looks from the
   *  successor's side sees nothing (the meta-driver's fifth divergence class exists precisely to
   *  detect this drift; measured shape: AC-938 `supersedes:[AC-934]` with AC-934's `supersededBy: []`
   *  empty).
   *
   *  Called AFTER this record's own write/commit so the id it names already exists. ⛔ Declaration
   *  only — the successor's status is NOT touched here (that is `disposeDeclaredSupersedes`, and it
   *  belongs to the successor being in force, not to someone else's retirement).
   *
   *  Read from the MERGED view (write param ?? stored field) so a `patch`-style re-write of an
   *  already-retired record still repairs a one-way carrier — the idempotent no-op costs no commit. */
  function mirrorSupersededByToSuccessors(o: {
    id: string;
    supersededBy: string[] | undefined;
    storedSupersededBy: unknown;
  }): void {
    const retiredBy = Array.isArray(o.supersededBy)
      ? o.supersededBy
      : (Array.isArray(o.storedSupersededBy) ? (o.storedSupersededBy as unknown[]) : []);
    for (const newId of retiredBy.map(String).filter((t) => t.trim() !== "" && t !== o.id)) {
      if (!declareSupersedesOn(newId, o.id)) {
        console.error(`goal-store: ${o.id} declares superseded-by: [${newId}] but no record ${newId} exists — its supersedes list was not updated`);
      }
    }
  }

  return {
    discardGoalBranchNow,
    flipRecord,
    declareSupersedesOn,
    resolveDeclaredRetirementStatus,
    disposeDeclaredSupersedes,
    mirrorSupersededByToSuccessors,
  };
}

// task-body-by-id.ts — the ONE definition of "read a SET of task ids off disk into {id, body}".
//
// ── THE DEFECT THIS CLOSES ─────────────────────────────────────────────────────────────────────
// task gap-routine-semantic-dedup-scan-readtasks-duplicate (routine `semantic-dedup-scan`, finding
// `readtasks-duplicate`, runId `semantic-dedup-scan-1793943196283`, 2026-11-06): the SAME reader
// existed as two independent closures —
//   · `plugin/scripts/inner-wakeup-heartbeat-check.ts`  — inside `runMachineSlotRefill()`
//   · `plugin/scripts/ready-pool-check.ts`              — inside `main()`
// identical down to the `// advisory — a vanished id is not a failure` comment, differing only in
// which local variable held the directory. Both produced the SAME value for the SAME consumer
// (`analyzeSlotRefill`'s in-flight / closed-but-live view), so a change to one — the read order, the
// vanished-id policy, an id-normalisation — could land on one side and silently diverge the two
// slot-refill inputs that the AC53 end-invariant gate compares. This is not the first time it was
// filed: the same pair was reported on 2026-10-04, 2026-10-10 and 2026-10-13 as well (all
// `real-duplication`, all `extract`) and each earlier filing left both copies in place.
//
// ⛔ THE THIRD `readTasks` IS A DIFFERENT FUNCTION AND IS DELIBERATELY NOT MERGED HERE:
// `plugin/scripts/long-term-guarantee-goal-backed-check.ts`'s `readTasks(root, cutoffMs)` is a BULK
// projection over the WHOLE tasks dir producing `DeliveryCriticalTaskLike[]` (labels + goal_ac +
// filedAtMs), not an id-set reader producing `{id, body}`. It is not a superset and its only overlap
// is the name — the routine finding says so verbatim. Merging it would give one function two
// unrelated contracts. (Its NAME is the reason the finding kept clustering: a scan keyed on the
// symbol `readTasks` will keep seeing it. That is a naming collision, not duplication.)
//
// ── CONTRACT ──────────────────────────────────────────────────────────────────────────────────
//   readTaskBodiesById(tasksDir, ids) -> Array<{id, body}>
//     · ORDER follows `ids` (input order is the caller's, never re-sorted).
//     · a VANISHED id (`<tasksDir>/<id>.md` absent) is SKIPPED, not an error — the id sets come
//       from callers' own bookkeeping (a closed-but-live task may have been deleted, a worktree slug
//       may not resolve) and a missing id is advisory. This skip is the documented behaviour, NOT an
//       accident: it is the exact line `resolveInFlightId`'s header in slot-refill.ts warns about
//       (a truncated slug silently dropping out of the in-flight set under-counts it).
//     · `body` is the RAW file text (frontmatter included) — consumers run their own projections
//       (`parseTask`, touches extraction) over it; parsing here would be a second opinion.
//     · a read that FAILS for a present file (permissions, torn write) throws — that is not a
//       vanished id and must not be silently indistinguishable from one (hard rule 3b).
//
// PURE, read-only, no side effects beyond two fs syscalls per present id. Same shape the two
// consumers already had, so this extraction is behaviour-preserving.

import fs from "node:fs";
import path from "node:path";

/**
 * Read every id that currently exists as `<tasksDir>/<id>.md`, in input order.
 * @param {string} tasksDir absolute path of the task store directory (the caller's `<root>/tasks`)
 * @param {string[]} ids task ids, best-effort — absent ids are skipped (see CONTRACT above)
 * @returns {{id: string, body: string}[]}
 */
export function readTaskBodiesById(tasksDir, ids) {
  const out = [];
  for (const id of ids) {
    const file = path.join(tasksDir, `${id}.md`);
    if (!fs.existsSync(file)) continue; // advisory — a vanished id is not a failure
    out.push({ id, body: fs.readFileSync(file, "utf8") });
  }
  return out;
}

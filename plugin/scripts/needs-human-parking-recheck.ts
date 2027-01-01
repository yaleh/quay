#!/usr/bin/env node
// needs-human-parking-recheck.ts — 「停放理由已失效」的只读探测器
// (tasks/gap-meta-needs-human-parking-recheck)
//
// PROBLEM IT FIXES: a task flipped to `status: needs-human` by a MECHANICAL park decision records
// that decision in its `## Needs-Human` block (`- 阻碍原因：unsatisfiableUnannotatedAc=[…]`).
// Nothing ever re-ran that criterion. When the criterion was later REPAIRED
// (`judgeUnsatisfiableUnannotatedAc` split its phrase families, 2026-10-22), the task stayed parked
// and the goal AC it blocks kept failing every round — AC-919 read `fail` for 42 consecutive rounds
// while its ONLY blocking criterion was already clean, and no product reported the contradiction.
//
// ⛔ The archived `archive/2026-09-07-zero-call-scripts/plugin/scripts/needs-human-recheck.ts` is NOT
// resurrected: it measured a TIME axis (ageDays) and a survival axis (ADR-022-retired `## Touches`),
// and never re-ran the parking criterion at all — re-instating it would answer a different question
// and still leave 「判据已修好、任务仍停」 invisible.
//
// WHAT IT DOES (a DETECTOR, never a gate; ⛔ it NEVER writes `status`):
//   for every `status: needs-human` task it reads the LAST parking record, identifies the
//   mechanical judge NAMED in it, RE-RUNS that judge against the task's CURRENT body, and
//   reports ONLY the tasks whose criterion is clean today while the task is still parked. A task whose
//   criterion still fires, a task parked for a non-mechanical reason, and a task whose input could not
//   be read are all NOT reported — they are counted in their own buckets instead.
//
// ⛔ EVERY PRODUCER OF A PARKING RECORD MUST BE READ (tasks/gap-meta-readparkingrecord):
//   a parking reason is written into the task body by more than one mechanism, and a reader that knows
//   only ONE of them makes the OTHER mechanisms' entire population permanently `not-evaluated` — the
//   reason is then never re-judged and a stale park can never be reported for it. That is EXACTLY what
//   happened while this file read only `## Needs-Human`: the worker path parks via
//   `- 未落地原因：` inside `## Blocker` (worker-driver.projectBlockerToTaskRecord), and a HUMAN park is
//   written by hand as a dated `人工暂停` line — measured 2026-11-06: 4 of 4 needs-human tasks landed in
//   `not-evaluated` while none of them was actually unreadable. ⇒ PARKING_RECORD_SOURCES is the
//   registry of record SHAPES, and `readParkingRecord` takes the LAST record across ALL of them.
//   ⛔ Adding a producer without adding its shape here re-creates the same defect, silently.
//   THE FIFTH PRODUCER (tasks/gap-meta-renderhumancallbody-2): `meta-driver.renderHumanCallBody` files
//   this layer's OWN human escalations (`gap-meta-call-*`) and stamped only a line-start `**PARKED**`
//   marker — a MARKER, never a record — so every escalation the meta-driver itself filed read
//   `not-evaluated` (measured 2027-01-01T08:20:54Z: `not-evaluated: 8`, 4 of them `gap-meta-call-*`)
//   and 「这次人工裁定是否已过期」 was unmeasured for exactly this layer's output. TWO halves, one defect:
//   the WRITER now emits an explicit `## Needs-Human` / `阻碍原因：` record (the registered shape this
//   file already reads), and the reader registers the producer's LEGACY marker body (see
//   MECHANICAL_HUMAN_CALL_PARK_RE) so the already-filed population — which can never be re-rendered —
//   leaves `not-evaluated` too. ⛔ A marker is not a record: the marker answers 「要不要派发」, the record
//   answers 「为什么停在这里、该由谁重判」.
//
// ⛔ A SHAPE IS A LABEL A HUMAN ACTUALLY WRITES, not only the literal the driver emits
//   (tasks/gap-meta-needs-human-parking-recheck-4). The `## Needs-Human` block is authored by hand as often
//   as by `markNeedsHuman`, and humans label the reason two other ways inside it: a bullet-less
//   `阻碍原因：…` and a bold `**为什么是 needs-human**：…`. Measured 2026-12-16T19:20:55Z
//   (parking.needsHuman.counts): `not-evaluated: 2` of 2 needs-human tasks — `gap-goal920-…` for the
//   missing bullet, `gap-goal918-…` for the bold label — i.e. the ENTIRE live population was unreadable
//   and 「停放原因是否已过期」 was measured for nobody. ⇒ the bullet is optional on the driver's label and
//   the human's label has its own registered shape. ⛔ The fix belongs in the READER: the human's parking
//   note is a record, never something to rewrite into the driver's vocabulary.
//
// FOUR STATES (硬规则 3b: 「读不懂」must never share a value with 「查过且干净」):
//   parking-reason-stale  REPORTED — the recorded judge re-runs clean TODAY, task still needs-human
//   still-blocked         not reported — the recorded judge still fires (parking is still justified)
//   no-registered-judge   not reported — the recorded reason names no re-runnable mechanical judge
//                                       (includes every HUMAN park: a human decision has no mechanical
//                                       judge to re-run, which is a reading, not a failure to read)
//   not-evaluated         not reported — NO record under ANY registered shape / a record with no
//                                       readable reason line / the reason is the producer's own
//                                       「读不出」哨兵 / the judge itself returned `evaluated:false`
//
// ⛔ WHY IT DOES NOT RE-ENQUEUE (人 2026-09-20 逐字裁定：「needs-human 本来就不应该有『可机械再入队』的
// 路径。」): the missing product here is the REPORT — a human decision to un-park stays human. This
// module therefore has no write mode at all; `scanNeedsHumanParking` is a pure read.
//
// SINGLE SOURCE of the judges: the SAME function that parked the task is imported and re-run
// (⛔ 不新建并行判据、⛔ 不复制一份词表) — see PARKING_JUDGES.
//
// ⛔ A PARKING REASON WITH NO REGISTERED JUDGE IS AN INVISIBLE PARK (tasks/gap-meta-recheckneedshumanparking):
//   the registry above started with ONE entry (`unsatisfiableUnannotatedAc`), while the WORKER path
//   parks on a DIFFERENT criterion — `- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并
//   勾选 AC` (worker-driver.acShortCircuitVerdict) — so that whole family fell in
//   `no-registered-judge` and was never re-judged. Measured 2026-12-11 (parking.needsHuman.counts):
//   `no-registered-judge: 5` of 9 parked tasks, `still-blocked: 0`; AC-965's carrier
//   `gap-fleet-concurrency-resource-scan` sat on that reason while its AC block was ALREADY 5/5 ticked
//   and the flip gate returned `pass` — the task's real blocker (nothing re-queued it) was invisible on
//   the human face. ⇒ the AC-completion criterion is now REGISTERED (`acNotAllChecked`, below).
//
// LIVE CONSUMER (AC: 「接到一个每轮真跑的活消费者上」): promotion-driver.ts calls
// `recheckNeedsHumanParking` once per resident round, writes the reading to
// `.quay/needs-human-parking-recheck.json` (durable, observable) and carries it in the round JSON
// event as `needs_human_parking`; a non-empty `stale` list is also printed to stderr so a human
// reading the driver log sees it without querying anything.
//
// Run:
//   node --experimental-strip-types plugin/scripts/needs-human-parking-recheck.ts [--root <dir>] [--json]
//
// Exit codes: 0 = detector ran (a stale park is a FINDING, not an error — same convention as
// ready-pool-check / task-status-drift-check); 2 = usage error.
//
// ════════════════════════════════════════════════════════════════════════════════════════════════
// ARM 2 — body-PARKED tasks (tasks/gap-meta-needs-human-parking-recheck-2)
// ════════════════════════════════════════════════════════════════════════════════════════════════
//
// PROBLEM IT FIXES: `ready-pool-check.isParked` is only the EXCLUSION half. A task that stamps a
// line-start `**PARKED` marker drops out of the dispatch pool, and the marker's own un-park
// instruction ("run `git merge-base --is-ancestor <sha> develop && echo landed`; if it prints
// `landed`, delete the marker and flip done") is a sentence in the task body that NOTHING re-runs.
// Measured 2026-11-06: `gap-goal-driver-filing-ledger`'s declared check had been printing `landed`
// for hours, and the five remaining GOAL-914 tasks sat behind its `depends_on` edge, every round
// reading `stalled`/`world-gated` with nobody told that the block had already cleared.
//
// This is the SAME defect as the needs-human arm above, in the SECOND population — ⛔ not a new
// parallel mechanism: one file, one reading file, one per-round consumer, two arms. It re-runs the
// command the task body itself declares (timeout-bounded, capability-gated, read-only) and reports
// ONLY the tasks whose declared un-park condition ALREADY PASSES while the task is still PARKED.
// ⛔ It never deletes a marker and never writes `status`: deleting the marker stays the human/
// manager's act, exactly as re-enqueueing a needs-human task does.
//
// FOUR STATES (hard rule 3b again — the three failures the AC names are three DIFFERENT values):
//   unpark-passed       REPORTED — the declared command ran and met its declared expectation
//   unpark-still-blocked not reported — it ran and did NOT meet it (park is still justified)
//   no-unpark-check     not reported — the task declares no runnable command (prose condition only)
//   not-evaluated       not reported — timed out / could not spawn / exited 126-127 or 3 /
//                                       refused by the capability judge / declaration unreadable
// ⛔ `not-evaluated` never shares a value with `unpark-passed` NOR with `unpark-still-blocked`: an
// instrument that reports "still blocked" when it could not read the check is the exact inversion
// this repository's hard rule 3b forbids (a false 「一切正常」).
//
// ⛔ A SUBJECT THE READER CANNOT SEE IS NO SUBJECT (tasks/gap-ac1060-unpark-check-subject-and-polarity):
//   the declaration reader used to know only BULLET/BOLD label lines, so `## Unpark` — the heading form
//   the meta-call tasks and `gap-prompt-compact-real-retry-observation` write — was invisible, and a body
//   that declares a runnable check read `no-unpark-check` (measured 2026-12-27: `unpark-still-blocked: 0`,
//   `no-unpark-check: 3` — the arm judged nobody). A heading label now reads its SECTION, and the command
//   must be ANNOUNCED by position inside it (colon-terminated label, or a span opening its line) so a
//   prose path/variable cited in that section is never executed. ⛔ A code span that is present but not
//   announced gets its own note — 「有 span 但没说它是命令」 must not read as 「本来就没写命令」.
//
// ⛔ POLARITY IS MEASURED, NOT ASSUMED (same task): every entry carries `polarity` ∈
//   {`normal`, `inverted`, `unestablished`}. `normal` only after a pass SURVIVED marker removal;
//   `inverted` only when the marker-removed copy returned a definite non-zero exit (that is the
//   measurement proving 「exit 0 = still-parked」); everything else — including a check that is merely
//   red today — stays `unestablished`. ⛔ Folding 「没测出方向」 into `normal` would certify the very
//   inversion this arm exists to catch.
//
// ⛔ A PASS MUST SURVIVE THE MARKER BEING REMOVED (tasks/gap-meta-isbareassignmentcommand): the pass
//   predicate used to be 「the declared command exits 0 (and prints its declared token)」, which a
//   declaration whose SUCCESS CONDITION IS 「still parked」 satisfies EXACTLY —
//   `grep -q '^\*\*PARKED\*\*' tasks/x.md && echo still-parked` exits 0 precisely while the park holds,
//   and was reported `unpark-passed` (measured 2026-12-24T21:28:04Z: `gap-meta-rundraftcommitmentreadingpass`,
//   exitCode 0, output `still-parked`). ⇒ before minting a pass, the SAME command is re-run (same
//   deadline, same `runAcceptanceCapture` runner) in a fresh temp root over a copy of the task body with
//   every line-start `**PARKED**` line removed, and it must ALSO pass there: a check reading the un-park
//   RULING survives marker removal, a check reading the marker itself does not. If the copy still reads as
//   body-PARKED (a marker form the stripping predicate leaves in place) or that run does not pass, the
//   state is `not-evaluated` with a note naming the direction — ⛔ never `unpark-passed`, and ⛔ never
//   `unpark-still-blocked` (we have no verdict, 硬规则 3b).
//   ⛔ THE FALSIFIABILITY RUN IS NOT SEAM-INJECTABLE: it always goes to the production runner, never to
//   `opts.run`. A seam that could stub BOTH halves would mint a pass production can never produce — the
//   exact forgery this task's criterion pins (`run` pinned to exit 0 + `still-parked` must NOT read as a
//   pass). Known consequences, stated so they are not re-filed as bugs: a check that reads the OUTSIDE
//   world (git, network, a sibling artifact) has nothing to read in the isolated temp root and reads
//   `not-evaluated`; and a command naming an ABSOLUTE path into the live store still reads the live
//   marker there. 「解停」 under this arm therefore means 「the un-park ruling written into the task body
//   is visible, and the outcome does not depend on the marker」.
//
// ⛔ A TERMINAL TASK IS NOT AN UN-PARK SUBJECT (tasks/gap-meta-parkedunparkstate): the population is
//   selected by the line-start `**PARKED` marker alone, which says nothing about status — so a `done`
//   (or `superseded`) task whose marker was never deleted stayed in `entries` forever, and the only
//   remedy the reading offered was 「a person should delete that marker」. Measured 2026-12-21T04:44:07Z
//   (parking.parked.entries): `gap-ac255-worker-kind-explicit-stop-never-resumed` — status `done`,
//   state `unpark-passed` — re-reported every round. A terminal task can never be dispatched, so its
//   park cannot be cleared by anybody: the entry is not an action item, it is marker RESIDUE.
//   ⇒ the marker is still COUNTED (nothing is silently dropped: `parked_total` covers it) but it is
//   NOT evaluated and NOT reported: `terminal_markers` names every such task so a human can delete the
//   stale marker deliberately. ⛔ The fix is here, in the READER's actionable population — never a
//   status write, never a deleted marker (both stay the human/manager's act), never a re-admission to
//   dispatch. ⛔ And a task whose status CANNOT be read is not assumed terminal (hard rule 6: 缺值 =
//   未查 ⇒ it keeps being evaluated, so 「读不懂」 cannot silently vacate the arm).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDirectEntry, readFrontmatter } from "./gate-script-base.ts";
import { TASK_STATUS } from "./task-status.ts";
import { extractSection } from "./task-schema.ts";
// The AC/DoD heading VOCABULARY (⛔ never a local copy of it): the same registry BOTH shape judges read.
import { SHAPE_SECTIONS } from "./shape-sections.ts";
// The AC-completion criterion the WORKER path parks on — the flip gate's verdict FUNCTION (the one that
// writes the recorded `AC 未全勾（checked N/M…）` sentence via worker-driver.acShortCircuitVerdict), and
// its `（待外部）`/外层验证 item classifier. ⛔ Imported, never re-implemented (same rule as PARKING_JUDGES).
import { flipAcGateVerdict } from "./fan-in-ac-completion-gate.ts";
import { isOuterVerificationItem } from "./slot-refill.ts";
// SINGLE SOURCE of the parking judge: the function that produced the recorded `unsatisfiableUnannotatedAc=[…]`
// reason is the ONE that re-runs it. ⛔ Never re-implement the criterion here (that would be a parallel
// mechanism whose "clean" could drift from the gate's).
//
// `isParked` is imported for the SAME reason on ARM 2: "which tasks are body-PARKED" is already decided
// by the dispatch pool's own reader (line-start `**PARKED`, code spans/fences masked). ⛔ Re-deriving
// the marker here would let this detector report on a population the pool does not actually exclude.
import { judgeUnsatisfiableUnannotatedAc, isParked } from "./ready-pool-check.ts";
// The `## Blocker` record's READER lives in the module that WRITES it (tasks/gap-meta-readparkingrecord):
// the worker path parks tasks, and a consumer that re-spells `## Blocker` / `未落地原因` on its own is a
// second vocabulary that silently drifts from the writer. ⛔ Not re-implemented here.
import { blockerRecordInBody } from "./worker-driver.ts";
// 「这个任务还能不能被派发」= the status layer's OWN partition (`done`/`superseded` = terminal), imported
// from its canonical home (tasks/gap-meta-parkedunparkstate). ⛔ Not re-spelled as a local literal list:
// a fourth copy of the terminal words is exactly the drift `TERMINAL_TASK_STATUSES` exists to prevent.
// (No new import cost — `ready-pool-check.ts` above already pulls this module in.)
import { isTerminalTaskStatus } from "./driver-filters.ts";
// The TWO mechanisms ARM 2 borrows instead of re-inventing:
//   * `runAcceptanceCapture` — THIS repo's single "run a shell command under a hard deadline" runner
//     (SIGKILL on expiry, ETIMEDOUT mapped before anything else). ⛔ No hand-rolled spawnSync here.
//   * `judgeCriterionCapability` — THIS repo's single "is this command a READING or an ACTION?" judge
//     (tasks/gap-criterion-side-effect-unguarded-at-write-and-execution-surface). An unpark command is
//     re-run EVERY ROUND with nobody watching, so it must clear the same capability bar a goal
//     criterion does. ⛔ A local verb denylist would be exactly the spelling-based judgment that
//     module's header measured and rejected (87 false hits on this repository's own criteria).
import { runAcceptanceCapture } from "../../packages/quay/src/core/acceptance-runner.ts";
import {
  judgeCriterionCapability,
  readCapabilityDeclaration,
  type CapabilityDeclaration,
} from "../../packages/quay/src/core/criterion-capability.ts";

/** The reading file's repo-relative path (gitignored runtime log, promotion-round.jsonl 同族). */
export const PARKING_READING_REL = path.join(".quay", "needs-human-parking-recheck.json");

/** 「该停放的判据今日还发不发火」的四态。⛔ `not-evaluated` 是独立取值，不与 `clean` 同形。 */
export type ParkingState = "parking-reason-stale" | "still-blocked" | "no-registered-judge" | "not-evaluated";

/** One re-runnable mechanical parking judge. `token` is what the recorded 阻碍原因 line must CONTAIN to
 *  identify this judge; `judge` is the SAME function the parking path used, applied to the current body. */
export interface ParkingJudge {
  name: string;
  token: string;
  /** Three-valued by contract: `evaluated:false` (could not read the input) is DISTINCT from clean. */
  judge: (body: string) => { evaluated: boolean; status?: string; hits: unknown[]; reason?: string };
}

/** The AC/DoD heading FAMILIES a parked task's body may use — the union of every shape's registered
 *  list, read from the SINGLE registry (`shape-sections.ts`, the same table the shape judges read).
 *  ⛔ No heading is invented here; this is only WHICH heading the boxes sit under. The union (rather
 *  than one shape's list) is required because a parking record does not say which shape the task was
 *  authored in, and the AC-completion judgment is identical under every shape's heading. */
const SHAPE_LIST = Object.values(SHAPE_SECTIONS) as ReadonlyArray<{ readonly ac: readonly string[]; readonly dod: readonly string[] }>;
function headingFamily(kind: "ac" | "dod"): readonly string[] {
  return Object.freeze([...new Set(SHAPE_LIST.flatMap((s) => s[kind]))]);
}
const AC_HEADINGS = headingFamily("ac");
const DOD_HEADINGS = headingFamily("dod");

/** The FIRST section found under an alias list, or null when none matches. ⛔ Not `sectionAfterHeading`
 *  (kernel): it folds 「heading absent」 and 「heading present but empty」 into `""`, and this judge must
 *  tell them apart (an ABSENT AC+DoD pair is 未评估, an EMPTY one is a real reading). */
function firstSection(body: string, headings: readonly string[]): string | null {
  for (const h of headings) {
    const sec = extractSection(body, h);
    if (sec !== null) return sec;
  }
  return null;
}

/** The UNCHECKED checkbox item texts of a section, fence-masked (`[~]` counts as unchecked — the same
 *  semantics as the kernel's countAcCheckboxes). Only the HIT LIST is built from these texts; the
 *  clean/hit VERDICT is the imported criterion's (see judgeAcNotAllChecked). The matcher mirrors
 *  ready-pool-check's unexported `uncheckedItems(stripFencedBlocks(…))`; its item texts and item
 *  classification are pinned by `JUDGE2(b)` / `JUDGE2(e)`, and `JUDGE2(c)` pins the VERDICT against the
 *  flip gate over every real `tasks/*.md` body the gate can read
 *  (plugin/test/needs-human-parking-recheck.test.mjs). */
function uncheckedItemTexts(section: string | null): string[] {
  if (section === null) return [];
  const unfenced = section.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, "");
  return (unfenced.match(/^\s*-\s+\[[^xX]\]\s+(.+)$/gm) ?? [])
    .map((line) => line.replace(/^\s*-\s+\[[^xX]\]\s+/, "").trim())
    .filter(Boolean);
}

/** JUDGE 2 — 「AC 未全勾」 (tasks/gap-meta-recheckneedshumanparking): the criterion the WORKER path
 *  parks on. Re-runs the AC-COMPLETION gate's own verdict function against the CURRENT body:
 *    hit   ⟺ the flip gate still refuses (`AC 未全勾（checked N/M…）`) — the park is still justified
 *    clean ⟺ the gate now allows the flip (all ticked / no boxes / only （待外部）·外层验证 items left)
 *    not-evaluated ⟺ NEITHER an AC nor a DoD section can be located at all (硬规则 3b — never clean)
 *
 *  ⛔ WHY the second half exists (and why it is NOT a parallel criterion): `flipAcGateVerdict` refuses
 *  to evaluate unless BOTH the AC **and** the DoD section are recognizable (`sectionFound` conjoins
 *  them) and the body's shape is registered. That conjunction is correct for a done-flip and WRONG for
 *  a parking re-check: the parked task declared its boxes under whatever headings it has, and a body
 *  carrying only ONE of the two sections still states a re-runnable criterion. ⇒ when the gate cannot
 *  read the pair, the boxes are read from the SAME registry vocabulary and the SAME item classifier
 *  (`isOuterVerificationItem`, the classifier `isLandedCodeComplete` itself uses), and `not-evaluated`
 *  is reserved for the body that declares NEITHER section — the convention the module's OTHER
 *  registered judge (`judgeUnsatisfiableUnannotatedAc`) already uses. */
export function judgeAcNotAllChecked(body: string): { evaluated: boolean; status?: string; hits: unknown[]; reason?: string } {
  const gate = flipAcGateVerdict(String(body ?? ""));
  const acText = firstSection(String(body ?? ""), AC_HEADINGS);
  const dodText = firstSection(String(body ?? ""), DOD_HEADINGS);
  const pending = [...uncheckedItemTexts(acText), ...uncheckedItemTexts(dodText)].filter((item) => !isOuterVerificationItem(item));
  // ① The gate could read the body ⇒ its verdict IS the answer (the recorded reason's own producer).
  if (gate.status !== "not-evaluated") {
    if (gate.ok) return { evaluated: true, status: "clean", hits: [] };
    return { evaluated: true, status: "hit", hits: pending.length > 0 ? pending : [gate.message] };
  }
  // ② The gate could not read the section PAIR. Read the sections that ARE declared; 未评估 only when
  //    the body declares neither (an unreadable input never reads as clean).
  if (acText === null && dodText === null) {
    return { evaluated: false, status: "not-evaluated", hits: [], reason: "no-ac-or-dod-section" };
  }
  return { evaluated: true, status: pending.length > 0 ? "hit" : "clean", hits: pending };
}

/** The registry. Adding a judge = adding an entry whose `token` matches the reason string the parking
 *  path writes AND whose `judge` is the same function that path calls. ⛔ Never a re-implementation. */
export const PARKING_JUDGES: readonly ParkingJudge[] = Object.freeze([
  Object.freeze({
    name: "unsatisfiableUnannotatedAc",
    token: "unsatisfiableUnannotatedAc=[",
    judge: judgeUnsatisfiableUnannotatedAc,
  }),
  Object.freeze({
    // EVERY producer of this family opens with this sentence: the worker short-circuit
    // (`AC 未全勾（checked N/M，剩余未勾 K）——续做只需验证并勾选 AC`, the recorded 未落地原因), its
    // unreadable-input branch (`AC 未全勾（AC/DoD 段缺失或无法识别…）`), the flip gate
    // (`AC 未全勾（checked N/M…）——未翻 done`) and fan-in's suite前 ac-precheck
    // (`AC 未全勾（N/M）——suite 前 fail-fast 拒翻`). The token only IDENTIFIES the family — the verdict
    // is re-run against the current body (never read off the recorded text).
    name: "acNotAllChecked",
    token: "AC 未全勾",
    judge: judgeAcNotAllChecked,
  }),
]);

/** A task's parking record: `found` = SOME registered producer left a record; `reason` = its reason text
 *  (null when the record carries no readable reason — 读不懂, ⛔ not "no parking reason"); `source` =
 *  WHICH producer's shape it was read from (null when `found:false`), so a reader can see that e.g. a
 *  human park was read rather than silently skipped. */
export interface ParkingRecord {
  found: boolean;
  reason: string | null;
  source: string | null;
}

/** One parking-record SHAPE — a producer that writes a parking reason into the task body. `locate` returns
 *  the record's position in the body (line index; used to pick the LATEST record when a task was parked
 *  more than once, possibly by DIFFERENT producers) plus its reason, or null when this producer left none.
 *
 *  ⛔ A producer whose shape is not registered here makes its whole population `not-evaluated` forever —
 *  the defect this registry exists to prevent (see the header). */
export interface ParkingRecordSource {
  name: string;
  locate: (body: string) => { index: number; reason: string | null } | null;
}

/** The `阻碍原因：` line inside the LAST `## Needs-Human` section (driver-filters.markNeedsHuman).
 *
 *  ⛔ THE BULLET IS OPTIONAL, deliberately: the driver writes `- 阻碍原因：…`, but a HUMAN parking a task
 *  by hand opens the line with the label alone (`阻碍原因：GOAL-920 充分性 insufficient：…`, measured
 *  2026-12-16 on `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`). The label is the
 *  record; the bullet is the producer's decoration. Requiring it made that parking record unreadable —
 *  「读不懂」 was then counted as `not-evaluated` and the reason could never be re-judged. */
const NEEDS_HUMAN_REASON_RE = /^\s*(?:[-*]\s+)?阻碍原因\s*[:：]\s*(.*)$/;

/** The OTHER hand-written reason form INSIDE `## Needs-Human`: a human explains the park with
 *  `**为什么是 needs-human**：<理由>` instead of the driver's `阻碍原因` label (measured 2026-12-16 on
 *  `gap-goal918-guardrail-dilution-needs-window-ruling`). It is a REASON, not a missing record: the
 *  surrounding `**` are markdown emphasis on the label, so both are optional — only a line start counts
 *  (位置判定, 硬规则 ②). */
const NEEDS_HUMAN_WHY_RE = /^\s*(?:\*\*)?\s*为什么是\s*needs-?human\s*(?:\*\*)?\s*[:：]\s*(.*)$/;

/** A HUMAN park's record. `markNeedsHuman` / `projectBlockerToTaskRecord` are driver-only, so a human (or
 *  a manager session) parks a task by writing the reason into the body BY HAND — the live form is a dated
 *  line start: `2026-11-06 人工暂停（宿主降载期间）：… 恢复条件：…`. 位置判定 (硬规则 ②): only a LINE
 *  START counts, so a body QUOTING someone else's pause line is not itself parked. */
const MANUAL_PAUSE_RE = /^\s*(?:\*\*)?\d{4}-\d{2}-\d{2}\s*人工暂停/;

/** A MECHANICALLY-FILED HUMAN-CALL PARK, announced by its own marker — the FIFTH registered shape
 *  (tasks/gap-meta-renderhumancallbody-2).
 *
 *  ⛔ THE DEFECT THIS PINS: `meta-driver.renderHumanCallBody` files every human escalation as a
 *  `status: needs-human` task and stamps the line-start `**PARKED**` marker — but until this entry the
 *  marker was the ONLY thing it wrote, and a MARKER IS NOT A RECORD (the marker answers 「要不要派发」;
 *  the record answers 「为什么停在这里、该由谁重判」). No registered shape matched, so EVERY escalation
 *  this layer filed read `not-evaluated` — measured 2027-01-01T08:20:54Z (`parking.needsHuman.counts`):
 *  `not-evaluated: 8`, of which 4 were `gap-meta-call-*`. 「这次人工裁定是否已过期」 was therefore an
 *  UNMEASURED quantity for exactly the escalations this layer produces.
 *
 *  ⛔ WHY THE MARKER'S OWN WORDS ARE PART OF THE SHAPE (and not a bare line-start MARKER test): the
 *  marker alone is the DISPATCH-POOL signal (`ready-pool-check.PARKED_MARKER_RE`), written by other
 *  producers too, with reasons that live ELSEWHERE (a `## Blocker` record, a hand-written pause line).
 *  Folding every marker into 「a parking record with a reason」 would give a needs-human task that
 *  carries ONLY a generic marker the definite verdict `no-registered-judge` instead of the honest
 *  `not-evaluated` (硬规则 3b: 「有标记但没写理由」 must not read like 「写了理由」). What makes THIS
 *  marker a record is what it says: the park was **机械立案** and is **等人工裁定 / 等人工处置** — a
 *  human-call park, whose honest reading is `no-registered-judge` (a human decision has no mechanical
 *  judge to re-run). Two producers stamp that sentence (`meta-driver.renderHumanCallBody` for
 *  `gap-meta-call-*` escalations, `goal-driver` for the dead-end ladder's `ask-human` rung), which is
 *  why the shape keys on the ANNOUNCEMENT and not on a producer name.
 *
 *  ⛔ It stays registered even after the WRITER emits an explicit `## Needs-Human` record (the same
 *  task): bodies filed BEFORE that change can never be re-rendered, and 「legacy population stays
 *  permanently unreadable」 is the exact defect this registry exists to prevent. The explicit record
 *  wins for fresh bodies by position (it sits below the marker, and `readParkingRecord` takes the LAST
 *  record) — provenance stays visible in `source`. */
const MECHANICAL_HUMAN_CALL_PARK_RE = /^\*\*PARKED\*\*[（(][^）)]*机械立案[；;]\s*等人工(?:裁定|处置)/;

/** One line, fence-masked: a `## Blocker` / `人工暂停` inside a fenced block is a CITATION, not a record. */
function fenceMaskLines(lines: readonly string[]): boolean[] {
  const masked: boolean[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) { masked.push(inFence); inFence = !inFence; continue; }
    masked.push(inFence);
  }
  return masked;
}

function fenceMask(body: string): boolean[] {
  return fenceMaskLines(String(body ?? "").split(/\r?\n/));
}

/** The LAST line of the LAST `## Needs-Human` section that matches `re`, fence-masked; `capture[1]` is the
 *  reason. Shared by the section's TWO reason forms so neither can drift from the other's position rules. */
function lastNeedsHumanReasonLine(body: string, re: RegExp): { index: number; reason: string | null } | null {
  const section = lastSection(body, "Needs-Human");
  if (section === null) return null;
  const masked = fenceMaskLines(section.lines);
  let hit: { index: number; reason: string | null } | null = null;
  for (let i = 0; i < section.lines.length; i++) {
    if (masked[i]) continue;
    const m = re.exec(section.lines[i]);
    if (!m) continue;
    const reason = m[1].trim();
    hit = { index: section.start + 1 + i, reason: reason === "" ? null : reason };
  }
  return hit;
}

/** The registered record SHAPES. Registering a shape = naming the SAME labels the producer writes; the
 *  `## Blocker` entry delegates to `blockerRecordInBody` in worker-driver.ts so the label pair
 *  (heading + `未落地原因`) is single-sourced with the writer (⛔ never a copied second vocabulary). */
export const PARKING_RECORD_SOURCES: readonly ParkingRecordSource[] = Object.freeze([
  Object.freeze({
    // driver-filters.markNeedsHuman — the mechanical park path (the original population).
    name: "markNeedsHuman(## Needs-Human / 阻碍原因)",
    locate: (body: string) => {
      const hit = lastNeedsHumanReasonLine(body, NEEDS_HUMAN_REASON_RE);
      if (hit !== null) return hit;
      const section = lastSection(body, "Needs-Human");
      if (section === null) return null;
      // Section present, no reason line ⇒ a RECORD we could not read (⛔ not 「没有停放」).
      return { index: section.start, reason: null };
    },
  }),
  Object.freeze({
    // A HUMAN park whose reason lives inside `## Needs-Human` under the hand-written label
    // (`**为什么是 needs-human**：…`, or the bullet-less `阻碍原因：…`) — same section, same content,
    // a different label a human actually writes. Its own entry (rather than folding both into the one
    // above) keeps 「which form was read」 visible in `source` AND lets the LATEST record win when a task
    // carries the driver's line AND a human's later explanation.
    name: "manual(## Needs-Human / 为什么是 needs-human)",
    locate: (body: string) => lastNeedsHumanReasonLine(body, NEEDS_HUMAN_WHY_RE),
  }),
  Object.freeze({
    // worker-driver.projectBlockerToTaskRecord — the exited-not-landed path.
    name: "projectBlockerToTaskRecord(## Blocker / 未落地原因)",
    locate: (body: string) => blockerRecordInBody(body),
  }),
  Object.freeze({
    // A human/manager park, written by hand into the body.
    name: "manual(人工暂停 line)",
    locate: (body: string) => {
      const lines = String(body ?? "").split(/\r?\n/);
      const masked = fenceMask(body);
      let hit: { index: number; reason: string | null } | null = null;
      for (let i = 0; i < lines.length; i++) {
        if (masked[i]) continue;
        if (!MANUAL_PAUSE_RE.test(lines[i])) continue;
        const text = lines[i].replace(/^\s*(?:\*\*)?/, "").trim();
        hit = { index: i, reason: text === "" ? null : text };
      }
      return hit;
    },
  }),
  Object.freeze({
    // A mechanically-filed HUMAN-CALL park, announced by its own marker (see
    // MECHANICAL_HUMAN_CALL_PARK_RE): meta-driver.renderHumanCallBody's `gap-meta-call-*` escalations
    // and goal-driver's dead-end `ask-human` carriers, in the shape they stamped BEFORE the writer
    // emitted an explicit record. Its reason is the marker's own text: verbatim from the body, ⛔ never
    // synthesised here. It names no mechanical judge — which is the HONEST reading for a human decision
    // (`no-registered-judge`, the same bucket as every human park), ⛔ not a failure to read.
    name: "producer(**PARKED** 机械立案；等人工裁定·处置)",
    locate: (body: string) => {
      const lines = String(body ?? "").split(/\r?\n/);
      const masked = fenceMask(body);
      let hit: { index: number; reason: string | null } | null = null;
      for (let i = 0; i < lines.length; i++) {
        if (masked[i]) continue;
        const text = lines[i].trim();
        if (!MECHANICAL_HUMAN_CALL_PARK_RE.test(text)) continue;
        const reason = text.replace(/^\*\*PARKED\*\*\s*/, "").trim();
        hit = { index: i, reason: reason === "" ? null : reason };
      }
      return hit;
    },
  }),
]);

/** One task's recheck verdict. `note` explains a non-stale state (never used to dress up `not-evaluated`
 *  as a pass); `currentHits` carries the judge's current offending items verbatim when it still fires. */
export interface ParkingRecheck {
  id: string;
  state: ParkingState;
  judge: string | null;
  recordedReason: string | null;
  currentHits: string[];
  note: string | null;
}

/** Collective reading over the needs-human store (ARM 1). `evaluated:false` means the store itself
 *  could not be read — an EMPTY stale list then must not read as 「没有任何失效停放」 (硬规则 3b). */
export interface NeedsHumanParkingReading {
  at: string;
  root: string;
  evaluated: boolean;
  reason: string | null;
  needs_human_total: number;
  reported_stale: number;
  counts: Record<ParkingState, number>;
  stale: ParkingRecheck[];
  tasks: ParkingRecheck[];
}

/** The LAST `## <heading>` section: its heading's line index + its body lines (a task may carry several
 *  `## Needs-Human` blocks — one per park — and the LATEST one is the current parking reason). Fence-aware:
 *  a heading inside a fenced block is not a heading (位置判定, 硬规则 2). Null when the heading is absent. */
function lastSection(body: string, heading: string): { start: number; lines: string[] } | null {
  const lines = String(body ?? "").split(/\r?\n/);
  const headingRe = new RegExp(`^##\\s+${heading}\\s*$`);
  let inFence = false;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; continue; }
    if (!inFence && headingRe.test(lines[i])) start = i;
  }
  if (start === -1) return null;
  const out: string[] = [];
  inFence = false;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; out.push(lines[i]); continue; }
    if (!inFence && /^#{1,2}\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return { start, lines: out };
}

/** Read the LAST parking record out of a task body, across EVERY registered producer shape — the record
 *  written most recently in the body wins, whichever mechanism wrote it (a task re-parked by a different
 *  path is parked for the NEWER reason). ⛔ Reading only one shape makes the other producers' entire
 *  population permanently unreadable (the defect this registry fixes; see the header).
 *
 *  `found:false` (no shape matched ⇒ nobody recorded a reason) and `found:true, reason:null` (a record
 *  exists but carries no readable reason) are BOTH unreadable input and map to `not-evaluated`. */
export function readParkingRecord(body: string): ParkingRecord {
  let best: { index: number; reason: string | null; source: string } | null = null;
  for (const source of PARKING_RECORD_SOURCES) {
    const hit = source.locate(body);
    if (hit === null) continue;
    // `>=`: on a tie the LATER registry entry wins — order-insensitive because a tie means two shapes
    // landed on the same line, which only happens for a line that is simultaneously both, and either
    // reading of it is the same line.
    if (best === null || hit.index >= best.index) best = { ...hit, source: source.name };
  }
  if (best === null) return { found: false, reason: null, source: null };
  return { found: true, reason: best.reason, source: best.source };
}

/** Identify + re-run the judge named in a recorded reason. Pure: reads only the two strings.
 *  ⛔ The registered judge is RE-RUN — the recorded reason is used ONLY to identify WHICH judge was
 *  applied, never as evidence that the criterion is (or is not) still satisfied. */
export function recheckOne(id: string, body: string): ParkingRecheck {
  const record = readParkingRecord(body);
  if (!record.found) {
    return {
      id,
      state: "not-evaluated",
      judge: null,
      recordedReason: null,
      currentHits: [],
      note: `no parking record under any registered shape on a needs-human task (shapes: ${PARKING_RECORD_SOURCES.map((s) => s.name).join(", ")})`,
    };
  }
  if (record.reason === null) {
    return { id, state: "not-evaluated", judge: null, recordedReason: null, currentHits: [], note: `parking record (${record.source}) carries no readable reason` };
  }
  const entry = PARKING_JUDGES.find((j) => record.reason!.includes(j.token)) ?? null;
  if (entry === null) {
    return {
      id,
      state: "no-registered-judge",
      judge: null,
      recordedReason: record.reason,
      currentHits: [],
      note: `recorded reason (via ${record.source}) names no re-runnable mechanical judge (registry: ${PARKING_JUDGES.map((j) => j.name).join(", ")})`,
    };
  }
  const verdict = entry.judge(body);
  if (!verdict || verdict.evaluated !== true) {
    return {
      id,
      state: "not-evaluated",
      judge: entry.name,
      recordedReason: record.reason,
      currentHits: [],
      note: `judge ${entry.name} could not evaluate the current body (${verdict && verdict.reason ? verdict.reason : "no reason given"})`,
    };
  }
  const hits = Array.isArray(verdict.hits) ? verdict.hits.map(String) : [];
  if (hits.length > 0) {
    return { id, state: "still-blocked", judge: entry.name, recordedReason: record.reason, currentHits: hits, note: `judge ${entry.name} still fires` };
  }
  return {
    id,
    state: "parking-reason-stale",
    judge: entry.name,
    recordedReason: record.reason,
    currentHits: [],
    note: `parked on ${entry.name} which is CLEAN on the current body — the parking reason has expired`,
  };
}

/** Scan `tasks/*.md` for `status: needs-human` and re-check each one's parking reason. Read-only:
 *  nothing under `root` is written (the caller may choose to persist the READING, never the status). */
export function scanNeedsHumanParking(root: string, now: Date = new Date()): NeedsHumanParkingReading {
  const counts: Record<ParkingState, number> = {
    "parking-reason-stale": 0,
    "still-blocked": 0,
    "no-registered-judge": 0,
    "not-evaluated": 0,
  };
  const base: NeedsHumanParkingReading = {
    at: now.toISOString(),
    root,
    evaluated: true,
    reason: null,
    needs_human_total: 0,
    reported_stale: 0,
    counts,
    stale: [],
    tasks: [],
  };
  const tasksDir = path.join(root, "tasks");
  if (!fs.existsSync(tasksDir)) {
    // 缺目录 ≠ 没有失效停放 (硬规则 3b): report UNEVALUATED, never an empty all-clear list.
    return { ...base, evaluated: false, reason: "no-tasks-dir" };
  }
  const tasks: ParkingRecheck[] = [];
  for (const file of fs.readdirSync(tasksDir).sort()) {
    if (!file.endsWith(".md")) continue;
    const abs = path.join(tasksDir, file);
    const fm = readFrontmatter(abs);
    if (!fm || fm.status !== TASK_STATUS.NEEDS_HUMAN) continue;
    let body: string;
    try {
      body = fs.readFileSync(abs, "utf8");
    } catch (e) {
      tasks.push({
        id: String(fm.id || path.basename(file, ".md")),
        state: "not-evaluated",
        judge: null,
        recordedReason: null,
        currentHits: [],
        note: `task file unreadable (${e instanceof Error ? e.message : String(e)})`,
      });
      continue;
    }
    tasks.push(recheckOne(String(fm.id || path.basename(file, ".md")), body));
  }
  for (const t of tasks) counts[t.state] += 1;
  const stale = tasks.filter((t) => t.state === "parking-reason-stale");
  return { ...base, needs_human_total: tasks.length, reported_stale: stale.length, counts, stale, tasks };
}

/** Persist the READING (never a status). Returns the absolute path written. The file is rewritten each
 *  driver round so 「最近一次读数」is always on disk; a stale list of ZERO is written too — with
 *  `evaluated` telling the reader which of 「没有失效停放」/「没查成」 it is. */
export function writeParkingReading(root: string, reading: ParkingReading): string {
  const file = path.join(root, PARKING_READING_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(reading, null, 2)}\n`, "utf8");
  return file;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// ARM 2 — body-PARKED tasks: re-run the un-park command the task body itself declares
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Per-command deadline. A declared un-park check is re-run EVERY driver round (default 30s), so an
 *  unbounded one would stall the loop; the runner kills it (SIGKILL) at this deadline and the task
 *  reads `not-evaluated (timeout)` — never `still-blocked`, which would be a verdict we do not have. */
export const DEFAULT_UNPARK_TIMEOUT_MS = 10_000;

/** The four values of the parked arm. ⛔ `not-evaluated` is INDEPENDENT of both `unpark-passed` and
 *  `unpark-still-blocked` (hard rule 3b): "we ran it and the park still holds" and "we could not run
 *  it" are different facts and must not share a value. */
export type ParkedUnparkState = "unpark-passed" | "unpark-still-blocked" | "no-unpark-check" | "not-evaluated";

/** What a task body declares about its own un-parking. `found:false` = the body announces no un-park
 *  check at all (not the same as announcing one that has no runnable command — see `command:null`). */
export interface UnparkDeclaration {
  found: boolean;
  /** the shell command the declaration puts in an inline code span, or null when it declares none */
  command: string | null;
  /** the stdout token the declaration says must appear (`输出 `landed``), or null when it names none */
  expectedOutput: string | null;
  /** present when the declaration carries a code span that could not be read as a command */
  problem: string | null;
  /** the code span when EVERY span in the declaration is CITED as deprecated — the body names no
   *  live check (a DIFFERENT fact from 「no code span at all」, so it gets its own field and its own
   *  note; both are `no-unpark-check`) */
  deprecatedCitation?: string | null;
  /** the FIRST code span when the declaration carries span(s) but NONE is announced as a command
   *  (no colon-terminated label, none opening its line) — a citation in prose, ⛔ never executed and
   *  ⛔ never reported as 「本来就没写命令」 (both are `no-unpark-check`, different notes) */
  unannouncedSpan?: string | null;
  /** a LATER label line in the same body that declares no runnable command (prose / deprecated
   *  citation / an un-announced span). Recorded because the reader chose an EARLIER runnable
   *  declaration over it: a human acting on the resulting un-park signal must see that the body also
   *  says 「先人工裁定」-style things below it. ⛔ Never a reason to run anything. */
  laterProseLabel?: string | null;
}

/** What the reader ESTABLISHED this round about a declaration's DIRECTION — i.e. whether its `exit 0`
 *  can even mean 「阻塞已解除」. ⛔ Three values, and 「没判定」 is its own: an instrument that folds
 *  「没测出方向」 into `normal` would certify exactly the inversion this arm exists to catch (硬规则 3b).
 *    `normal`        a pass that SURVIVED marker removal ⇒ exit 0 means 「the un-park ruling is visible」
 *    `inverted`      MEASURED: its exit 0 IS the still-parked state (the marker-removed copy exited non-0)
 *    `unestablished` no verdict on the direction (still-blocked today, unreadable, refused, timed out,
 *                    no command at all) */
export type UnparkPolarity = "normal" | "inverted" | "unestablished";

/** One PARKED task's verdict. `output` is the tail of the command's own combined stdout/stderr, kept
 *  so a reader can argue with the verdict without re-running anything. */
export interface ParkedUnparkEntry {
  id: string;
  status: string | null;
  state: ParkedUnparkState;
  command: string | null;
  expectedOutput: string | null;
  exitCode: number | null;
  output: string | null;
  polarity: UnparkPolarity;
  note: string | null;
}

/** A body-PARKED task at a TERMINAL status (`done` / `superseded`, the partition `driver-filters.ts`
 *  owns). It carries the marker, so it is COUNTED in `parked_total`, but it has NO verdict: nothing can
 *  un-park a task that can never be dispatched again, so running its declared check would only mint a
 *  false action item. Named (not just counted) so the residue markers are enumerable — hard rule 3
 *  (枚举，不布尔): 「N terminal markers」 with no ids is a number nobody can act on. */
export interface TerminalMarker {
  id: string;
  status: string;
}

/** The parked arm's collective reading. `evaluated:false` = the task store itself could not be read,
 *  so an EMPTY `entries` must not read as 「没有一条 PARKED 的解停条件成立」 (硬规则 3b). */
export interface ParkedUnparkReading {
  at: string;
  root: string;
  evaluated: boolean;
  reason: string | null;
  /** EVERY task carrying the line-start marker: the evaluated population (`tasks`) plus the terminal
   *  ones (`terminal_markers`). ⛔ `parked_total === tasks.length + terminal_markers.length` — a marker
   *  is never dropped because its task happens to be terminal (硬规则 3: the count is a partition). */
  parked_total: number;
  reported_passed: number;
  timeout_ms: number;
  counts: Record<ParkedUnparkState, number>;
  /** the ACTIONABLE population: unpark-passed ⊆ entries */
  entries: ParkedUnparkEntry[];
  /** every evaluated PARKED task (the four states partition this list, ⛔ not `parked_total`) */
  tasks: ParkedUnparkEntry[];
  /** marker-carrying tasks whose status is terminal — counted, never evaluated, never reported */
  terminal_markers: TerminalMarker[];
}

/** The command outcome the arm needs (a structural subset of `AcceptanceCaptureResult`). */
export interface UnparkRunResult {
  code: number | null;
  timedOut: boolean;
  output: string;
  error: string | null;
}

/** Injectable seams. ⛔ The DEFAULTS are the production mechanisms (the repo's shell runner and its
 *  capability judge); a test may inject to drive a state, but the real-store test reads the real arm. */
export interface ParkedUnparkOptions {
  now?: Date;
  timeoutMs?: number;
  /** the cwd the declared command runs in (the scan root — NOT the caller's cwd) */
  cwd?: string;
  run?: (command: string, timeoutMs: number) => UnparkRunResult;
  capability?: (command: string) => { capability: string; code: string | null; reasons?: unknown[] };
  /** inversion-of-control seam for the declaration file (tests point it at a fixture) */
  declaration?: CapabilityDeclaration;
}

/**
 * The line that ANNOUNCES an un-park check. Position-anchored (hard rule ②): only a line START —
 * after an optional blockquote `>`, an optional markdown heading opener `##`, an optional list bullet,
 * and an optional bold opener — counts, so a task DISCUSSING un-park conditions
 * (`gap-per-test-tail-percentiles-conditional`, whose `解除条件：…` sits mid-line inside a
 * `**PARKED**（…）` parenthetical) is not read as declaring one.
 * The live forms covered: `- **unpark 检查（只读、可直接跑）**：`cmd``,
 * `> **Unpark 判据（可跑，一条命令）**：` followed by the command on the next quoted line, and the
 * HEADING form `## Unpark` / `## Unpark / 完成检查` whose command sits in the SECTION below it.
 */
export const UNPARK_LABEL_RE =
  /^\s*(?:>\s*)?(?:#{1,6}\s+)?(?:[-*+]\s+)?(?:\*\*|__)?\s*(?:unpark\b|解除\s*park|解停|解除条件|解除停放)/i;

/**
 * A markdown HEADING opener (`## Unpark`, `> ## 解除条件`).
 *
 * ⛔ THE DEFECT THIS PINS (tasks/gap-ac1060-unpark-check-subject-and-polarity): a declaration announced
 * by a HEADING carries its command in the section BELOW the label line, and the bullet-only block
 * reader stopped at the first bullet — so `tasks/gap-prompt-compact-real-retry-observation.md`
 * (`## Unpark / 完成检查` + `- 只读命令（可直接跑）：`cmd``) read as `no-unpark-check`, i.e. the arm
 * claimed 「该任务没有检查」 about a body that declares a runnable one. Measured 2026-12-27
 * (`parking.parked.counts`): `no-unpark-check: 3`, `unpark-still-blocked: 0` — the arm judged NOBODY
 * while a real, falsifiable subject was sitting in the store. A subject the reader cannot see is the
 * same failure as no subject at all (硬规则 3b: 「读不懂」 must not look like 「本来就没有」).
 */
const UNPARK_HEADING_RE = /^\s*(?:>\s*)?#{1,6}\s+/;

/** The declared expected-stdout token: `输出 `online`` / `prints `landed`` / `outputs `X``. */
const EXPECTED_OUTPUT_RE = /(?:输出|prints?|outputs?|includes?)\s*[:：]?\s*`([^`\n]+)`/i;

/** One inline code span of a declaration block. `start`/`end` are offsets into the BLOCK (the span
 *  text itself is never a command separator, so a span always lies inside one clause). */
interface CodeSpan {
  start: number;
  end: number;
  raw: string;
  value: string;
}

/** Every inline code span of a declaration block, in source order. A span never crosses a newline
 *  (`` `…` `` is an inline span, not a fence), which is what lets a caller treat it as one clause. */
function codeSpans(block: string): CodeSpan[] {
  const out: CodeSpan[] = [];
  const re = /`([^`\n]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: m[1].trim() });
  }
  return out;
}

/** The words that say a predicate is NO LONGER the condition — 「旧谓词（`X`）**已废弃**」. */
const DEPRECATION_MARKER_RE = /已废弃|废弃|作废|deprecated|obsolete|旧谓词|旧判据/i;

/**
 * Is `spans[k]` a CITATION of a deprecated predicate rather than the declaration's live check?
 *
 * ⛔ THE DEFECT THIS PINS (tasks/gap-meta-checkparkedone): `tasks/gap-prompt-compact-pilot.md`'s
 * `## Unpark` block says 「⛔ 旧谓词（`realRetryDriven===true`）**已废弃**」 — the span is named ONLY to
 * be disowned — and the reader ran it anyway, reporting a false `unpark-passed` forever. 硬规则 ②
 * (judge by position): a span sitting in a clause that says it is deprecated is a citation, and the
 * live check — if the body still declares one — is some LATER span.
 *
 * The window is the CLAUSE that contains the span (text between `。` / `；` / `;` / newline), not the
 * whole block: a deprecation marker in a NEIGHBOURING sentence must not disown an unrelated check.
 */
function isDeprecatedCitation(block: string, spans: CodeSpan[], k: number): boolean {
  const from = k === 0 ? 0 : spans[k - 1].end;
  const to = k + 1 < spans.length ? spans[k + 1].start : block.length;
  const clause = block
    .slice(from, to)
    .split(/[。；;\n]/)
    .find((c) => c.includes(spans[k].raw));
  return clause !== undefined && DEPRECATION_MARKER_RE.test(clause);
}

/**
 * Is this whole command a bare shell ASSIGNMENT (`name=value`, optionally `export`ed)?
 *
 * ⛔ 硬规则 4: an assignment exits 0 BY CONSTRUCTION — its status is an identity, not a measurement —
 * so running one and reading exit 0 as 「解停条件已成立」 is a false un-park signal that can never
 * fail. Measured (tasks/gap-meta-checkparkedone): `realRetryDriven===true` read as `unpark-passed`
 * with `exitCode: 0` while the task body itself said the condition did NOT hold.
 *
 * A command with a separator (`;`, `&&`, `||`, `|`) is NOT bare: its status is the LAST command's,
 * which is a real reading. Quoted runs are collapsed first so an assignment VALUE containing `;`
 * (`FOO="a;b"`) is still recognised as the assignment it is.
 */
export function isBareAssignmentCommand(command: string): boolean {
  const unquoted = command.trim().replace(/'(?:[^']*)'|"(?:[^"\\]|\\.)*"/g, "Q");
  return /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]\n]*\])?\+?=\S*$/.test(unquoted);
}

/**
 * Is `span` ANNOUNCED as the declaration's command, or is it a prose citation that merely sits in the
 * same section?
 *
 * ⛔ WHY THIS IS NEEDED once a `## Unpark` HEADING is a label: the block is then a whole SECTION, whose
 * first inline code span is very often prose — `- **完成判据**：`docs/x.json` 记录 …` names a FILE, and
 * `- 入场条件：…（`QUAY_WORKER_PROMPT_PACKET_TASKS` 只按 id 列表）…` names a VARIABLE. Running the first
 * span blindly executes a path (exit 127) and turns a real subject into `not-evaluated`. A live
 * declaration announces its command BY POSITION (硬规则 ②, the same discipline as the label reader):
 *   ① a colon-terminated label immediately before the span — `- 只读命令（可直接跑）：`cmd``,
 *      `- **unpark 检查（只读、可直接跑）**：`cmd``, `**Unpark 检查**：`cmd``;
 *   ② the span OPENS the line's content (after `>`, a bullet and/or a bold opener) — ``> `cmd` ``.
 * A span embedded mid-sentence is a citation, ⛔ never the check.
 */
function isAnnouncedCommand(block: string, span: CodeSpan): boolean {
  const lineStart = block.lastIndexOf("\n", span.start) + 1;
  const before = block.slice(lineStart, span.start);
  return /[:：][ \t]*$/.test(before) || /^\s*(?:>\s*)*(?:[-*+]\s+)?(?:\*\*|__)?[ \t]*$/.test(before);
}

/**
 * A declaration's block: the continuation lines after a BULLET/BOLD label (stop at a blank line, a
 * heading, or a NEW bullet/declaration), or the SECTION body after a HEADING label (stop at the next
 * heading). Capped so a pathological body cannot make one declaration swallow the rest of the task.
 *
 * ⛔ A heading label is a section, not a one-line clause: its command lives on the first ANNOUNCED
 * span below it (see `isAnnouncedCommand`), which is what makes `## Unpark` + `- 只读命令：`cmd``
 * readable at all. The heading form is read FENCE-AWARE for the same reason the scan is: a command
 * quoted inside a fenced block is a citation, and the section boundary must not be a ``` line.
 */
function unparkDeclarationBlock(lines: string[], startIdx: number): string[] {
  if (UNPARK_HEADING_RE.test(lines[startIdx])) {
    const out = [lines[startIdx]];
    let inFence = false;
    for (let i = startIdx + 1; i < lines.length && out.length < 40; i++) {
      const line = lines[i];
      if (/^\s*(?:>\s*)?(?:```|~~~)/.test(line)) {
        inFence = !inFence;
        out.push(line);
        continue;
      }
      if (!inFence && UNPARK_HEADING_RE.test(line)) break;
      out.push(line);
    }
    return out;
  }
  const out = [lines[startIdx]];
  for (let i = startIdx + 1; i < lines.length && out.length < 12; i++) {
    const line = lines[i];
    if (line.trim() === "") break;
    if (/^\s*(?:>\s*)?#{1,6}\s/.test(line)) break;
    if (/^\s*(?:>\s*)?[-*+]\s+/.test(line)) break;
    if (UNPARK_LABEL_RE.test(line)) break;
    out.push(line);
  }
  return out;
}

/**
 * Read the declaration ANNOUNCED at `lines[start]` (one label line + its block), or `null` when that
 * label line yields neither a command nor an unreadable span. Fence-aware by construction: the caller
 * only reports label lines that sit OUTSIDE a fence, and the block reader keeps fenced lines inside the
 * block so a quoted command is still a citation (位置判定, 硬规则 ②).
 */
function declarationAt(lines: string[], start: number): UnparkDeclaration {
  const block = unparkDeclarationBlock(lines, start).join("\n");
  // The FIRST *LIVE*, *ANNOUNCED* inline code span is the command: every live form puts it there (after
  // a colon-terminated label, or opening its line), before the prose that explains what its output
  // means. Two spans are skipped and both get their own note, because they are DIFFERENT facts:
  //   * one the declaration disowns as deprecated (`isDeprecatedCitation`) — running it is how a body
  //     that says 「已废弃」 produced a permanent false `unpark-passed`;
  //   * one that is not announced as a command (`isAnnouncedCommand`) — in a `## Unpark` SECTION the
  //     first span is regularly a file path / variable name inside prose.
  // No live span at all = a prose-only condition, which is NOT a failure to read (it is a condition
  // only a human can judge) ⇒ `no-unpark-check`.
  const spans = codeSpans(block);
  if (spans.length === 0) return { found: true, command: null, expectedOutput: null, problem: null };
  const live = spans.findIndex((s, k) => !isDeprecatedCitation(block, spans, k) && isAnnouncedCommand(block, s));
  if (live === -1) {
    const rest = spans.reduce((acc, s) => acc.replace(s.raw, " "), block);
    const exp = EXPECTED_OUTPUT_RE.exec(rest);
    const expectedOutput = exp ? exp[1].trim() : null;
    // Every span is disowned ⇒ the body declares no live check, and says so in a distinct note so a
    // reader can tell 「旧检查已废弃」 from 「本来就没写命令」.
    if (spans.every((_, k) => isDeprecatedCitation(block, spans, k))) {
      return { found: true, command: null, expectedOutput, problem: null, deprecatedCitation: spans[0].value };
    }
    // Spans present but none ANNOUNCED as a command: a code span nobody labelled is a citation we must
    // not execute, and it must not read as 「本来就没写命令」 either ⇒ its own field + its own note.
    return { found: true, command: null, expectedOutput, problem: null, unannouncedSpan: spans[0].value };
  }
  const span = spans[live];
  const command = span.value;
  const rest = block.replace(span.raw, " ");
  const exp = EXPECTED_OUTPUT_RE.exec(rest);
  const expectedOutput = exp ? exp[1].trim() : null;
  // A code span that does not even START like a program is a declaration we could not read — that is
  // `not-evaluated` territory, ⛔ not "no command declared" (which would silently drop the task).
  if (!/^[\w./~$-]/.test(command)) {
    return { found: true, command: null, expectedOutput, problem: `declared code span is not command-shaped: ${JSON.stringify(command)}` };
  }
  return { found: true, command, expectedOutput, problem: null };
}

/** One line's worth of human description of a declaration that carries NO runnable command — used only
 *  to name it in a caveat, never to run anything. */
function describeNonRunnable(d: UnparkDeclaration): string {
  if (d.deprecatedCitation) return `deprecated citation ${JSON.stringify(d.deprecatedCitation)}`;
  if (d.unannouncedSpan) return `un-announced code span ${JSON.stringify(d.unannouncedSpan)}`;
  return "prose-only condition";
}

/**
 * Read the LIVE un-park declaration out of a task body. Fence-aware: a declaration quoted inside a
 * fenced block is a CITATION, not a declaration (位置判定, 硬规则 ②).
 *
 * ⛔ THE LAST *REAL* DECLARATION WINS, NOT MERELY THE LAST LABEL LINE
 *   (tasks/gap-ac1060-unpark-check-subject-and-polarity): a re-parked task's rewritten check must win,
 *   but 「先人工裁定」-style PROSE bullets are label lines too (`- **解除停放 = 人工裁定**（本节记录即
 *   裁定）…`), and taking the last label line blindly let such a bullet SHADOW a live check that sits
 *   ABOVE it. Measured 2026-12-27 on `tasks/gap-prompt-compact-pilot.md` while adding its real check:
 *   the reader returned the later prose bullet's deprecated citation and reported `no-unpark-check`,
 *   i.e. 「a real subject exists」 read exactly like 「no subject exists」 — the invisibility this task
 *   exists to remove. ⇒ scan back for the last declaration that is RUNNABLE (`command !== null`) or
 *   UNREADABLE (`problem !== null`, which must never be silently skipped); a prose/deprecated label line
 *   later in the body cannot retract it, and is named on the entry instead (`laterProseLabel`) so the
 *   caveat is never silent. When NO label line yields a runnable or unreadable declaration, the LAST one
 *   classifies the body (prose / deprecated citation) — the historical behaviour.
 */
export function readUnparkDeclaration(body: string): UnparkDeclaration {
  const lines = String(body ?? "").split(/\r?\n/);
  let inFence = false;
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:>\s*)?(?:```|~~~)/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (UNPARK_LABEL_RE.test(lines[i])) starts.push(i);
  }
  if (starts.length === 0) return { found: false, command: null, expectedOutput: null, problem: null };
  const decls = starts.map((s) => declarationAt(lines, s));
  for (let i = decls.length - 1; i >= 0; i--) {
    const d = decls[i];
    if (d.command === null && d.problem === null) continue;
    const later = decls.slice(i + 1);
    if (later.length === 0) return d;
    return { ...d, laterProseLabel: describeNonRunnable(later[later.length - 1]) };
  }
  return decls[decls.length - 1];
}

/** The production shell runner: this repo's ONE timeout-bounded runner, not a hand-rolled spawnSync. */
function defaultUnparkRun(command: string, timeoutMs: number, cwd: string): UnparkRunResult {
  const r = runAcceptanceCapture({ command, cwd, timeoutMs });
  return { code: r.code, timedOut: r.timedOut, output: r.output ?? "", error: r.error };
}

/** 126/127 = the command never got to run; 3 = this repo's 「I cannot evaluate this HERE」 convention.
 *  All three are `not-evaluated` for the same reason `verdictFromAcceptance` treats them that way. */
const NOT_EVALUABLE_EXIT_CODES = new Set([3, 126, 127]);

/** The marker line's OWN prefix — the stripping predicate's anchor. ⛔ It is a PREFIX test on the
 *  trimmed line (line-start position, 硬规则 ②), never a `includes` anywhere in the body: the normal way
 *  to record 「I stamped it」 is to quote the marker, and a quoted mention must not be stripped. A marker
 *  FORM this leaves in place is caught by `isParked` on the COPY (see `whyPassIsNotFalsifiable`). */
const PARKED_MARKER_LINE_PREFIX = "**PARKED**";

/** The task body with every line-start `**PARKED**` line removed — the copy the falsifiability run runs
 *  against. Pure (no I/O), so the stripping rule itself is directly testable. */
export function stripParkedMarkerLines(body: string): string {
  return String(body ?? "")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith(PARKED_MARKER_LINE_PREFIX))
    .join("\n");
}

/**
 * Why a would-be `unpark-passed` is NOT falsifiable, or `null` when it is.
 *
 * ⛔ THE DEFECT THIS PINS (tasks/gap-meta-isbareassignmentcommand): a declaration whose SUCCESS CONDITION
 * IS 「still parked」 (`grep -q '^\*\*PARKED\*\*' tasks/x.md && echo still-parked`) satisfies
 * 「exited 0 (plus its declared token, when it names one)」 EXACTLY, so the arm reported a still-parked
 * task as un-parked (measured 2026-12-24T21:28:04Z). A pass is a READING only if it survives the marker
 * being removed: re-run the SAME command, same deadline, same runner, in a fresh temp root over a copy
 * with every line-start `**PARKED**` line removed, and require it to pass there too. A check reading the
 * un-park RULING survives; a check reading the marker itself does not.
 *
 * ⛔ THE `run` SEAM IS DELIBERATELY NOT USED HERE — this pass always goes to the production runner
 * (`defaultUnparkRun` ⇒ `runAcceptanceCapture`). If a caller could stub this half too, 「the verdict
 * survived marker removal」 would be an echo of whatever the stub returned, and a host could mint a pass
 * that production can never produce. The injected seam stays what it is: a way to drive the FIRST
 * (declared-command) half, ⛔ never a way to certify the falsifiability half. `checkParkedOne`'s
 * 「pure apart from the injected seams」 contract is scoped accordingly: this half touches a throwaway
 * temp root and nothing else.
 *
 * ⛔ When the stripped copy still reads as body-PARKED (a marker form the stripping predicate did not
 * remove) the copy still says 「停着」, so its exit 0 would measure nothing: that is `not-evaluated` too —
 * the fail-SAFE direction, and the DIRECTION stays `unestablished` (we never ran the copy). The temp
 * root is removed in `finally`; nothing in the real workspace is written.
 *
 * ⇒ Returns the reason AND the `polarity` the run ESTABLISHED: a measured non-pass on the copy is the
 * only evidence in this module that a check's exit 0 is the still-parked state (`inverted`).
 */
function whyPassIsNotFalsifiable(
  id: string,
  body: string,
  decl: UnparkDeclaration,
  timeoutMs: number,
): { note: string; polarity: UnparkPolarity } | null {
  const stripped = stripParkedMarkerLines(body);
  if (isParked({ body: stripped })) {
    return {
      polarity: "unestablished",
      note: `unpark check PASSES today but its exit 0 cannot be shown to be falsifiable: a copy with every line-start ${PARKED_MARKER_LINE_PREFIX} line removed STILL reads as body-PARKED, so the copy itself says 「still parked」 — the check cannot tell blocked from unblocked (⛔ not a pass)`,
    };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unpark-marker-removed-"));
  try {
    fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
    fs.writeFileSync(path.join(dir, "tasks", `${id}.md`), stripped, "utf8");
    const r = defaultUnparkRun(String(decl.command ?? ""), timeoutMs, dir);
    const out = typeof r.output === "string" ? r.output : "";
    let how: string | null = null;
    if (r.timedOut) how = `was killed at the ${timeoutMs}ms deadline`;
    else if (r.error) how = `could not be spawned (${r.error})`;
    else if (r.code === null || NOT_EVALUABLE_EXIT_CODES.has(r.code)) how = `did not run (exit ${r.code})`;
    else if (r.code !== 0) how = `exited ${r.code}`;
    else if (decl.expectedOutput !== null && !out.includes(decl.expectedOutput))
      how = `exited 0 without the declared token ${JSON.stringify(decl.expectedOutput)}`;
    if (how === null) return null;
    // A DEFINITE exit on the copy (not a deadline, not a refusal-to-run) is the measurement that fixes
    // the direction: the same command that exits 0 here does NOT exit 0 once the marker is gone.
    const measured = !r.timedOut && r.error === null && r.code !== null && !NOT_EVALUABLE_EXIT_CODES.has(r.code);
    return {
      polarity: measured ? "inverted" : "unestablished",
      note: measured
        ? `INVERTED POLARITY — exit 0 是 still-parked，marker 移除后 exit ${String(r.code)}: on a temp-root copy with the PARKED marker removed (${String(decl.command ?? "")}) it ${how}, so this check's exit 0 IS the still-parked state and cannot tell blocked from unblocked (⛔ not a pass · ⛔ not still-blocked — we have no verdict; the task stays PARKED)`
        : `unpark check PASSES today but its exit 0 is not falsifiable: on a copy with every line-start ${PARKED_MARKER_LINE_PREFIX} line removed (temp root, ${String(decl.command ?? "")}) it ${how} — so its exit 0 cannot be read as 「the park has cleared」 (⛔ not a pass; the task stays PARKED)`,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Re-run one PARKED task's declared un-park check. Pure apart from the injected `run`/`capability`
 *  seams and the falsifiability pass's throwaway temp root (`whyPassIsNotFalsifiable`); it NEVER writes
 *  anything in the real workspace — no status, no marker, no task body. */
export function checkParkedOne(
  id: string,
  status: string | null,
  body: string,
  opts: ParkedUnparkOptions = {},
): ParkedUnparkEntry {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_UNPARK_TIMEOUT_MS;
  const decl = readUnparkDeclaration(body);
  // ⛔ `polarity` starts `unestablished` and is only raised by a MEASUREMENT (see `UnparkPolarity`): a
  // check that is simply red today says nothing about what its exit 0 would mean.
  const bare = {
    id,
    status,
    command: decl.command,
    expectedOutput: decl.expectedOutput,
    exitCode: null,
    output: null,
    polarity: "unestablished" as UnparkPolarity,
  };
  if (!decl.found) {
    return { ...bare, state: "no-unpark-check", note: "body announces no unpark check" };
  }
  if (decl.problem !== null) {
    return { ...bare, state: "not-evaluated", note: decl.problem };
  }
  if (decl.command === null) {
    return {
      ...bare,
      state: "no-unpark-check",
      note: decl.deprecatedCitation
        ? `the declaration's only code span is a CITATION of a DEPRECATED predicate (${JSON.stringify(decl.deprecatedCitation)}) — the body declares no live check`
        : decl.unannouncedSpan
          ? `the declaration carries a code span that is NOT announced as a command (${JSON.stringify(decl.unannouncedSpan)}) — no colon-terminated label, and it does not open its line — so it is a citation, ⛔ not run`
          : "declared unpark condition is prose — no runnable command in the declaration",
    };
  }
  // ⛔ 硬规则 4 before execution: a bare assignment exits 0 BY CONSTRUCTION, so its status is not a
  // reading of anything. Running it and reporting `unpark-passed` is the false un-park signal this
  // repair exists to kill — the task stays PARKED while the detector says the block has cleared.
  // `not-evaluated` (⛔ never `unpark-still-blocked`): we have no verdict, and saying 「still blocked」
  // would be one we do not have (hard rule 3b).
  if (isBareAssignmentCommand(decl.command)) {
    return {
      ...bare,
      state: "not-evaluated",
      note: `declared command is a bare shell ASSIGNMENT (${JSON.stringify(decl.command)}) — exit 0 is structural, not a measurement (硬规则 4)`,
    };
  }
  // ⛔ Capability before execution: an un-park command is re-run every round with nobody watching, so
  // it must be a READING. A refusal is a decision, not a verdict — it maps to `not-evaluated` with the
  // judge's own stable code in the note, never to `unpark-still-blocked`.
  const cap = opts.capability
    ? opts.capability(decl.command)
    : judgeCriterionCapability(decl.command, {
        root: opts.cwd ?? process.cwd(),
        ...(opts.declaration ? { declaration: opts.declaration } : {}),
      });
  if (cap.capability !== "read-only") {
    const detail = Array.isArray(cap.reasons)
      ? cap.reasons
          .map((r) => (r && typeof r === "object" && "rule" in (r as any) ? String((r as any).rule) : String(r)))
          .join(", ")
      : "";
    return {
      ...bare,
      state: "not-evaluated",
      note: `refused before execution by the criterion capability judge (${cap.code}${detail ? `: ${detail}` : ""})`,
    };
  }
  const run = opts.run ?? ((cmd: string, t: number) => defaultUnparkRun(cmd, t, opts.cwd ?? process.cwd()));
  const r = run(decl.command, timeoutMs);
  if (r.timedOut) {
    return { ...bare, state: "not-evaluated", note: `unpark command killed at the ${timeoutMs}ms deadline` };
  }
  if (r.error) {
    return { ...bare, state: "not-evaluated", note: `unpark command could not be spawned: ${r.error}` };
  }
  const output = typeof r.output === "string" ? r.output : "";
  if (r.code === null || NOT_EVALUABLE_EXIT_CODES.has(r.code)) {
    return { ...bare, exitCode: r.code, output, state: "not-evaluated", note: `unpark command did not run (exit ${r.code})` };
  }
  // PASS = the command's own exit status AND (when the declaration names one) the declared token.
  // ⛔ Exit 0 alone is NOT a pass for a declaration that says `→ 输出 online`: `gh api …` exits 0 while
  // printing `offline`, and reading that as 「解停条件已成立」 would be a false un-park signal.
  const missingToken = decl.expectedOutput !== null && !output.includes(decl.expectedOutput);
  if (r.code === 0 && !missingToken) {
    // ⛔ PRE-PASS FALSIFIABILITY (tasks/gap-meta-isbareassignmentcommand): 「exit 0 + token」 is ALSO
    // what a declaration whose success condition is 「still parked」 produces. Only a pass that survives
    // the PARKED marker being removed is a reading of the un-park condition; one that does not is
    // `not-evaluated` (⛔ never still-blocked — we have no verdict — and ⛔ never a pass).
    const notFalsifiable = whyPassIsNotFalsifiable(id, body, decl, timeoutMs);
    if (notFalsifiable !== null) {
      return {
        ...bare,
        exitCode: r.code,
        output,
        state: "not-evaluated",
        polarity: notFalsifiable.polarity,
        note: notFalsifiable.note,
      };
    }
    return {
      ...bare,
      exitCode: r.code,
      output,
      state: "unpark-passed",
      // ⛔ `normal` is a MEASUREMENT, not an assumption: this pass already survived the marker being
      // removed, which is exactly the evidence that its exit 0 tracks the un-park ruling.
      polarity: "normal",
      note:
        `unpark check PASSES today (exit 0${decl.expectedOutput ? `, output has ${JSON.stringify(decl.expectedOutput)}` : ""}) but the task is still PARKED` +
        (decl.laterProseLabel
          ? ` — ⚠ the body ALSO carries a LATER label line that declares no runnable command (${decl.laterProseLabel}); re-read it before acting on this un-park signal`
          : ""),
    };
  }
  return {
    ...bare,
    exitCode: r.code,
    output,
    state: "unpark-still-blocked",
    note:
      r.code === 0
        ? `exit 0 but output is missing the declared token ${JSON.stringify(decl.expectedOutput)}`
        : `unpark check still fails (exit ${r.code})`,
  };
}

/** Scan `tasks/*.md` for the line-start `**PARKED` marker and re-run each one's declared un-park
 *  check. Read-only: the marker and the status are NEVER touched (deleting the marker is the human/
 *  manager's act).
 *
 *  ⛔ A marker on a TERMINAL task (`done`/`superseded`) is residue, not an action item: it is counted in
 *  `parked_total` and named in `terminal_markers`, but it is NOT evaluated and NOT reported (see the
 *  ARM 2 header). Terminality is read from the status LAYER (`isTerminalTaskStatus`), never re-spelled
 *  here; a status that cannot be read is NOT terminal (hard rule 6 ⇒ keep evaluating it). */
export function scanParkedUnpark(root: string, opts: ParkedUnparkOptions = {}): ParkedUnparkReading {
  const now = opts.now ?? new Date();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_UNPARK_TIMEOUT_MS;
  const counts: Record<ParkedUnparkState, number> = {
    "unpark-passed": 0,
    "unpark-still-blocked": 0,
    "no-unpark-check": 0,
    "not-evaluated": 0,
  };
  const base: ParkedUnparkReading = {
    at: now.toISOString(),
    root,
    evaluated: true,
    reason: null,
    parked_total: 0,
    reported_passed: 0,
    timeout_ms: timeoutMs,
    counts,
    entries: [],
    tasks: [],
    terminal_markers: [],
  };
  const tasksDir = path.join(root, "tasks");
  if (!fs.existsSync(tasksDir)) {
    // 缺目录 ≠ 没有失效 PARKED (硬规则 3b): UNEVALUATED, never an empty all-clear list.
    return { ...base, evaluated: false, reason: "no-tasks-dir" };
  }
  const tasks: ParkedUnparkEntry[] = [];
  const terminalMarkers: TerminalMarker[] = [];
  for (const file of fs.readdirSync(tasksDir).sort()) {
    if (!file.endsWith(".md")) continue;
    const abs = path.join(tasksDir, file);
    const fallbackId = path.basename(file, ".md");
    const fm = readFrontmatter(abs);
    if (!fm) continue; // vanished/unparseable between readdir and read — not a parked task we can name
    let body: string;
    try {
      body = fs.readFileSync(abs, "utf8");
    } catch (e) {
      // 缺值 = 未查 (硬规则 6): a file we cannot read is `not-evaluated`, ⛔ not silently absent.
      tasks.push({
        id: String(fm.id || fallbackId),
        status: (fm.status as string) ?? null,
        state: "not-evaluated",
        command: null,
        expectedOutput: null,
        exitCode: null,
        output: null,
        polarity: "unestablished",
        note: `task file unreadable (${e instanceof Error ? e.message : String(e)})`,
      });
      continue;
    }
    if (!isParked({ body })) continue;
    const id = String(fm.id || fallbackId);
    const status = (fm.status as string) ?? null;
    // ⛔ The marker says 「paused」; the STATUS says whether anybody can still un-pause it. A terminal
    // task is never dispatched again, so its un-park check has no action behind it — evaluating it
    // would mint an action item no one can act on (the defect this arm was reporting, tasks/
    // gap-meta-parkedunparkstate). Counted, named, ⛔ not evaluated and ⛔ not reported.
    // `isTerminalTaskStatus(null|unknown)` = false ⇒ an unreadable status is still evaluated.
    if (isTerminalTaskStatus(status)) {
      terminalMarkers.push({ id, status: status as string });
      continue;
    }
    tasks.push(checkParkedOne(id, status, body, { ...opts, cwd: root, timeoutMs }));
  }
  for (const t of tasks) counts[t.state] += 1;
  const entries = tasks.filter((t) => t.state === "unpark-passed");
  return {
    ...base,
    parked_total: tasks.length + terminalMarkers.length,
    reported_passed: entries.length,
    counts,
    entries,
    tasks,
    terminal_markers: terminalMarkers,
  };
}

/** BOTH arms in ONE reading: the needs-human arm (parking reason expired) and the body-PARKED arm
 *  (declared un-park check already green). One file, one per-round consumer — ⛔ not two mechanisms. */
export interface ParkingReading extends NeedsHumanParkingReading {
  parked: ParkedUnparkReading;
}

export function scanParkingBoard(
  root: string,
  opts: { now?: Date; unpark?: ParkedUnparkOptions } = {},
): ParkingReading {
  const now = opts.now ?? new Date();
  return {
    ...scanNeedsHumanParking(root, now),
    parked: scanParkedUnpark(root, { ...(opts.unpark ?? {}), now }),
  };
}

const HELP = [
  "usage: node needs-human-parking-recheck.ts [--root <dir>] [--unpark-timeout-ms <n>] [--json]",
  "  Read-only detector over TWO parked populations:",
  "   needs-human: for every status:needs-human task, re-runs the mechanical judge named in its",
  "                ## Needs-Human record and reports ONLY the ones whose criterion is clean today.",
  "   body-PARKED: for every task carrying a line-start **PARKED marker, re-runs the un-park command",
  "                the body itself declares (timeout-bounded, capability-gated, read-only) and reports",
  "                ONLY the ones whose declared check ALREADY passes while the task is still parked.",
  "                A marker on a TERMINAL task (done/superseded) is residue: counted + named in",
  "                terminal_markers, never evaluated and never reported as an action item.",
  "  --unpark-timeout-ms <n>  per-command deadline for a declared un-park check (default 10000).",
  "  ⛔ Never writes status and never deletes a marker (un-parking stays human/manager). Exit 0 = ran; 2 = usage.",
].join("\n");

export function main(argv: string[]): number {
  const args = argv.slice(2);
  const asJson = args.includes("--json");
  let root = process.cwd();
  let unparkTimeoutMs: number | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json") continue;
    if (a === "--root") { root = args[++i] ?? ""; continue; }
    if (a.startsWith("--unpark-timeout-ms=")) {
      unparkTimeoutMs = Number(args[i].slice("--unpark-timeout-ms=".length));
      continue;
    }
    if (a === "--unpark-timeout-ms") {
      unparkTimeoutMs = Number(args[++i]);
      continue;
    }
    if (a === "--help" || a === "-h") { console.log(HELP); return 0; }
    console.error(`needs-human-parking-recheck: unknown argument: ${a}`);
    console.error(HELP);
    return 2;
  }
  if (!root) { console.error(HELP); return 2; }
  if (unparkTimeoutMs !== undefined && !(Number.isFinite(unparkTimeoutMs) && unparkTimeoutMs > 0)) {
    console.error(`needs-human-parking-recheck: --unpark-timeout-ms must be a positive number of ms`);
    return 2;
  }
  const rootDir = path.resolve(root);
  if (!fs.existsSync(rootDir)) {
    console.error(`needs-human-parking-recheck: root not found: ${rootDir}`);
    return 2;
  }
  const reading = scanParkingBoard(rootDir, unparkTimeoutMs === undefined ? {} : { unpark: { timeoutMs: unparkTimeoutMs } });
  if (asJson) {
    process.stdout.write(`${JSON.stringify(reading, null, 2)}\n`);
    return 0;
  }
  const parked = reading.parked;
  if (!reading.evaluated) {
    console.log(`needs-human-parking-recheck — NOT EVALUATED (${reading.reason}); no tasks dir at ${rootDir}`);
    return 0;
  }
  console.log(
    `needs-human-parking-recheck — ${reading.needs_human_total} needs-human task(s); ` +
      `stale=${reading.counts["parking-reason-stale"]}; still-blocked=${reading.counts["still-blocked"]}; ` +
      `no-registered-judge=${reading.counts["no-registered-judge"]}; not-evaluated=${reading.counts["not-evaluated"]}`,
  );
  for (const t of reading.stale) {
    console.log(`  [PARKING-REASON-STALE] ${t.id}  judge=${t.judge}  ${t.note}`);
  }
  console.log(
    `  body-PARKED — ${parked.parked_total} task(s); ` +
      `unpark-passed=${parked.counts["unpark-passed"]}; still-blocked=${parked.counts["unpark-still-blocked"]}; ` +
      `no-unpark-check=${parked.counts["no-unpark-check"]}; not-evaluated=${parked.counts["not-evaluated"]}; ` +
      `terminal-marker(residue)=${parked.terminal_markers.length}`,
  );
  for (const t of parked.entries) {
    console.log(`  [UNPARK-PASSED] ${t.id}  ${t.note}`);
  }
  for (const t of parked.terminal_markers) {
    console.log(`  [TERMINAL-MARKER] ${t.id}  status=${t.status} — the PARKED marker is residue on a terminal task (no un-park action exists)`);
  }
  return 0;
}

if (isDirectEntry(import.meta, undefined, "needs-human-parking-recheck")) {
  process.exit(main(process.argv));
}

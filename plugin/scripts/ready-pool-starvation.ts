// plugin/scripts/ready-pool-starvation.ts — the READ-ONLY starvation reading
// (tasks/gap-ready-pool-starvation-readings).
//
// PROBLEM IT FIXES: the loop's idle-slot accounting reports "the ready pool is empty" as a single
// number (`pool=0`, and the 72h attribution in docs/analysis/dispatch-gap-72h.json/.md: 187.56 idle
// slot-hours, task-not-ready 60.0%). `ready-pool-check --json` carries an `excluded[]` array with
// boolean `reasons` per ready task, but there is NO count per reason class and NO top-N list of the
// blocked tasks — so "why is nothing dispatchable" is answerable only by reading 3400 task bodies by
// hand. This script answers that question mechanically: it PARTITIONS every non-terminal task into
// exactly one reason class and prints the counts plus the N most actionable blocked tasks.
//
// WHAT IT DOES (read-only; a READING, never a gate):
//   1. Reads every `tasks/*.md` (frontmatter `status` via the single parser — ⛔ never a body-line
//      grep: ~75 task bodies carry prose lines that happen to start with `status:`, and a body match
//      would invent hundreds of phantom non-terminal tasks).
//   2. Keeps the NON-TERMINAL population (todo / ready / needs-human). A row whose status is not one
//      of the five lifecycle words (or missing) is ALSO kept, classified `unknown` — 缺值 = 未查
//      (hard rule 6); silently dropping it would make `sum(reasons)` disagree with the scan without
//      saying why.
//   3. Classifies each kept task into EXACTLY ONE reason, first match wins (the precedence IS the
//      reading — see REASON_PRECEDENCE for why an explicit human gate outranks a body marker):
//        needs-human            status: needs-human (an explicit human gate)
//        parked                 the LINE-START `**PARKED` marker (SAME judge as ready-pool-check)
//        non-dispatchable-label a label in NON_DISPATCHABLE_LABELS (fixture / ac — SAME single source)
//        compound-role          role: compound (an aggregate, never a dispatch unit)
//        deps-unmet             a LIVE unmet parent/depends_on edge (SAME judge: depsReadinessFor)
//        touches-missing        no `## Touches` section, or its must-exist entries majority-missing
//                               (SAME judge: checkTaskTouchesResolve)
//        todo-awaiting-promotion a todo that passes every above check — eligible, just not promoted
//        unknown                a status outside the five-word lifecycle (see 2)
//      A `ready` task that fails none of them is DISPATCHABLE and is listed in `dispatchable[]`
//      instead of being counted as starved.
//   4. Emits `reasons{}` (every class present, explicit 0s — an absent key would let a missing class
//      read as "no starvation there"), `total` (= sum of the class counts), `excludedTotal`
//      (= number of classified tasks), and `topBlocked[]` (≤ --top entries, most actionable first).
//      `total === excludedTotal` is the PARTITION INVARIANT; when it does not hold the script reports
//      `evaluated:false` + `partition-broken` instead of printing two numbers that disagree.
//   5. Carries the AC-open reading (`acOpen` per blocked task, `acOpenTotal`) because "how many
//      unchecked acceptance boxes are sitting in blocked tasks" is the other half of the同一 question
//      and was previously only obtainable by opening each body. A task whose AC/DoD section is absent
//      reads `acOpen: null` + increments `acOpenUnknown` — ⛔ never 0 (hard rule 3b: an unreadable
//      body must not look like "no open boxes").
//
// WHAT IT DOES NOT DO (deliberately):
//   - No writes. It never touches `tasks/**`, never flips a status, never writes a `.quay/` carrier.
//     Ready-pool-check owns promotion/retreat; this script only EXPLAINS its input.
//   - No scheduling decision. It does not recommend dispatch or reorder the pool; topBlocked is an
//     ordering for a human/manager reading, not a queue.
//   - No second implementation of any judge. Every predicate above is IMPORTED from its single
//     source (task-schema / ready-pool-check / touches-orthogonality-check / task-self-touch), so
//     this reading cannot drift from the dispatch decisions it explains.
//
// COST: the population is the NON-TERMINAL set (a handful), not the store (~3400 files), so the
// per-dep `git show <ref>:tasks/<id>.md` forks in depsReadinessFor are bounded by the pool size, not
// by history. Full-store cost is the frontmatter parse only.
//
// EXIT CODES: 0 = evaluated (whatever the counts are — this is a reading, not a gate);
//             2 = usage error; 3 = NOT-EVALUATED (input unreadable / partition broken) — ⛔ never 0,
//             and ⛔ never a zero-filled report (AC3).
//
// Usage:
//   node --experimental-strip-types plugin/scripts/ready-pool-starvation.ts [--root <dir>]
//        [--tasks-dir <dir>] [--develop <ref>] [--top <N>] [--json]

import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "./repo-root.ts";
import { parseTask, readFrontField } from "./task-schema.ts";
import { TASK_STATUS, TASK_STATUSES } from "./task-status.ts";
import { countCompletionCheckboxes, depsReadinessFor, isCompoundTask, isParked } from "./ready-pool-check.ts";
import { notEvaluatedReport } from "./not-evaluated-report.ts";
import { checkTaskTouchesResolve, NON_DISPATCHABLE_LABELS } from "./touches-orthogonality-check.ts";
import { helpExit, isDirectEntrySafe } from "./gate-script-base.ts";

/** The reason vocabulary, in PRECEDENCE order (first match wins). The order is not cosmetic:
 *  an explicit human gate (`needs-human`) outranks a body marker, a body marker outranks a kind-level
 *  label, a kind-level label outranks a decaying precondition (deps/touches), and "eligible but not
 *  promoted" is the LAST resort before `unknown`. A task therefore lands on the reason that a human
 *  must act on FIRST. */
export const REASON_PRECEDENCE = [
  "needs-human",
  "parked",
  "non-dispatchable-label",
  "compound-role",
  "deps-unmet",
  "touches-missing",
  "todo-awaiting-promotion",
  "unknown",
];

/** Actionability rank for `topBlocked` — LOWER is more actionable (sorted first). Distinct from
 *  REASON_PRECEDENCE on purpose: "which reason wins the classification" and "which blocked task a
 *  reader should look at first" are different questions (a promotion-eligible todo is the cheapest
 *  slot to recover; an `unknown` row needs investigation before anyone can act). */
export const ACTIONABLE_RANK = {
  "todo-awaiting-promotion": 0,
  "deps-unmet": 1,
  "touches-missing": 2,
  parked: 3,
  "needs-human": 4,
  "compound-role": 5,
  unknown: 6,
};

export const NON_TERMINAL_STATUSES = [TASK_STATUS.TODO, TASK_STATUS.READY, TASK_STATUS.NEEDS_HUMAN];
const TERMINAL_STATUSES = [TASK_STATUS.DONE, TASK_STATUS.SUPERSEDED];
const KNOWN_STATUSES = [...TASK_STATUSES];

const USAGE = `usage: ready-pool-starvation.ts [--root <dir>] [--tasks-dir <dir>] [--develop <ref>] [--top <N>] [--json]

Read-only: partition every NON-TERMINAL task (todo/ready/needs-human) into exactly one reason it is
not dispatchable, print per-reason counts + the N most actionable blocked tasks. Never writes.

  --root <dir>       repo root used to resolve ## Touches existence and the develop ref (default: this repo)
  --tasks-dir <dir>  task store (default: <root>/tasks)
  --develop <ref>    ref read for dependency status (default: develop; unreadable ref falls back to the
                     scanned store, exactly like ready-pool-check's deps judge)
  --top <N>          how many blocked tasks to list (default: 10)
  --json             machine-readable report on stdout
  --help             print this usage and exit 0

exit 0 = evaluated (counts are a reading, not a pass/fail) · 2 = usage · 3 = NOT-EVALUATED.`;

/** The line number of the first `**PARKED` marker (1-based), or null. Positional: the SAME line-start
 *  regex isParked uses, so "is it parked" and "which line parked it" cannot disagree. */
export function parkedMarkerLine(body) {
  const lines = String(body || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:>\s*)?\*\*PARKED\b/i.test(lines[i])) return i + 1;
  }
  return null;
}

/** Open completion boxes for a task body, three-valued (hard rule 3b): a number when the AC/DoD
 *  sections are both readable, `null` when either is absent/unrecognized (⛔ never 0). */
export function acOpenReading(body) {
  const cb = countCompletionCheckboxes(body);
  if (!cb.sectionFound) return null;
  const n = Number(cb.unchecked);
  return Number.isFinite(n) ? n : null;
}

/**
 * Classify ONE non-terminal task. Returns `{ reason, detail }`, or `null` when the task is
 * DISPATCHABLE (only reachable for a `ready` task that fails every blocking check).
 *
 * `root` is where `## Touches` entries are resolved; passing null skips the deps/touches judges
 * (used by nothing today — every caller passes a root — but keep the parameter honest rather than
 * silently substituting an empty map).
 */
export function classifyStarvation(task, allTasks, { root = null, develop = "develop" } = {}) {
  const status = task.status;
  if (status === TASK_STATUS.NEEDS_HUMAN) {
    return { reason: "needs-human", detail: "status: needs-human (awaiting a human ruling)" };
  }
  if (isParked(task)) {
    const line = parkedMarkerLine(task.body);
    return { reason: "parked", detail: `PARKED marker at line ${line == null ? "?" : line}` };
  }
  const badLabel = (task.labels || []).find((l) => NON_DISPATCHABLE_LABELS.includes(l));
  if (badLabel) {
    return { reason: "non-dispatchable-label", detail: `label: ${badLabel} (non-dispatchable by kind)` };
  }
  if (isCompoundTask(task)) {
    return { reason: "compound-role", detail: "role: compound (aggregate of children, never a dispatch unit)" };
  }
  const deps = depsReadinessFor(task, allTasks, root, develop);
  if (!deps.ready) {
    return { reason: "deps-unmet", detail: `live unmet deps: ${deps.blockingDeps.join(", ") || "<unknown>"}` };
  }
  const touches = checkTaskTouchesResolve(task.body, root);
  if (!touches.hasSection) {
    return { reason: "touches-missing", detail: "no ## Touches section" };
  }
  if (touches.majorityMissing) {
    return {
      reason: "touches-missing",
      detail: `${touches.missing}/${touches.mustExist} must-exist touches absent from the tree`,
    };
  }
  if (status === TASK_STATUS.TODO) {
    return { reason: "todo-awaiting-promotion", detail: "eligible todo: every check above passes, promotion is what is missing" };
  }
  return null;
}

/**
 * Build the report. Pure over the given store directory (no process.cwd() reads), so the fixture arm
 * and the production arm run the SAME code path — the fixture is not a rehearsal of a different judge.
 */
export function analyzeStarvation({ tasksDir, root, develop = "develop", top = 10 } = {}) {
  // AC3 shape rule (hard rule 3b): a NOT-EVALUATED report carries the named reason and NO counts.
  // `reasons: null` (not an all-zero map) is what makes "the store was unreadable" impossible to
  // mistake for "nothing is starved" — the whole point of the reading is that those two states were
  // previously indistinguishable.
  // The bone (`evaluated`/`reason`/`countsPolicy`) comes from the single envelope constructor; this
  // file declares the "null" policy — a count that could not be read is `null`, never 0 (硬规则 3b:
  // "the store was unreadable" and "nothing is starved" must not be the same object).
  const notEvaluated = (reason) =>
    notEvaluatedReport(reason, "null", {
      root: root || null,
      tasksDir: tasksDir || null,
      develop,
      scanned: null,
      population: null,
      excludedTotal: null,
      total: null,
      dispatchable: null,
      reasons: null,
      acOpenTotal: null,
      acOpenUnknown: null,
      top,
      truncated: false,
      topBlocked: [],
    });
  const report = {
    evaluated: false,
    reason: null,
    root: root || null,
    tasksDir: tasksDir || null,
    develop,
    scanned: 0,
    population: { todo: 0, ready: 0, "needs-human": 0, other: 0 },
    excludedTotal: 0,
    total: 0,
    dispatchable: [],
    reasons: Object.fromEntries(REASON_PRECEDENCE.map((r) => [r, 0])),
    acOpenTotal: 0,
    acOpenUnknown: 0,
    top,
    truncated: false,
    topBlocked: [],
  };

  // ── INPUT GATE (AC3): the tasks directory itself. An absent/unlistable store is NOT "0 starved
  // tasks" — it is a reading that did not happen, and it must be shaped so a caller cannot mistake
  // one for the other (no zero-filled `reasons`, a named `reason`, exit 3).
  if (!tasksDir) return notEvaluated("tasks-dir-not-provided");
  let fileNames;
  try {
    if (!fs.existsSync(tasksDir)) return notEvaluated("tasks-dir-missing");
    fileNames = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"));
  } catch (e) {
    return notEvaluated(`tasks-dir-unreadable: ${e && e.message ? e.message : String(e)}`);
  }

  const allTasks = new Map();
  const rows = [];
  for (const f of fileNames) {
    const id = f.replace(/\.md$/, "");
    let task;
    try {
      task = parseTask(fs.readFileSync(path.join(tasksDir, f), "utf8"));
    } catch (e) {
      // One unreadable FILE is still an unreadable input (AC3): a partial partition would report
      // "N tasks starved" while an unknown number of rows went unjudged. Fail closed, name the file.
      return notEvaluated(`task-file-unreadable: ${f} (${e && e.message ? e.message : String(e)})`);
    }
    task.id = id;
    const rawStatus = readFrontField(task.frontmatterRaw, "status");
    task.status = rawStatus === null ? "" : rawStatus;
    task.parent = readFrontField(task.frontmatterRaw, "parent");
    allTasks.set(id, task);
    rows.push(task);
  }
  report.scanned = rows.length;

  const blocked = [];
  for (const task of rows) {
    const status = task.status;
    if (TERMINAL_STATUSES.includes(status)) continue;
    if (!KNOWN_STATUSES.includes(status)) {
      report.population.other++;
      blocked.push({
        id: task.id,
        reason: "unknown",
        detail: status === "" ? "missing status field (缺值 = 未查)" : `unrecognized status: ${status}`,
        acOpen: acOpenReading(task.body),
      });
      continue;
    }
    report.population[status]++;
    const verdict = classifyStarvation(task, allTasks, { root, develop });
    if (verdict === null) {
      report.dispatchable.push(task.id);
      continue;
    }
    blocked.push({ id: task.id, ...verdict, acOpen: acOpenReading(task.body) });
  }

  for (const b of blocked) {
    if (!(b.reason in report.reasons)) {
      // Defensive: a reason outside the declared vocabulary would silently drop out of `sum(reasons)`.
      // Fail closed rather than print a partition that does not add up.
      return notEvaluated(`reason-outside-vocabulary: ${b.reason} (${b.id})`);
    }
    report.reasons[b.reason]++;
    if (b.acOpen === null) report.acOpenUnknown++;
    else report.acOpenTotal += b.acOpen;
  }

  report.excludedTotal = blocked.length;
  report.total = Object.values(report.reasons).reduce((a, n) => a + n, 0);
  report.dispatchable.sort();
  if (report.total !== report.excludedTotal) {
    // THE PARTITION INVARIANT, checked rather than assumed (Contract `starvation-partition`).
    return notEvaluated(`partition-broken: sum(reasons)=${report.total} != excludedTotal=${report.excludedTotal}`);
  }

  blocked.sort((a, b) => {
    const ra = ACTIONABLE_RANK[a.reason] ?? 99;
    const rb = ACTIONABLE_RANK[b.reason] ?? 99;
    if (ra !== rb) return ra - rb;
    return a.id.localeCompare(b.id);
  });
  report.topBlocked = blocked.slice(0, Math.max(0, top));
  report.truncated = blocked.length > report.topBlocked.length;
  report.evaluated = true;
  return report;
}

function printHuman(report) {
  if (!report.evaluated) {
    process.stdout.write(`ready-pool-starvation: NOT EVALUATED — ${report.reason}\n`);
    return;
  }
  const pop = Object.entries(report.population).map(([k, v]) => `${k}=${v}`).join(" ");
  process.stdout.write(`ready-pool-starvation: ${report.tasksDir} (scanned=${report.scanned}; ${pop})\n`);
  process.stdout.write(`  total=${report.total} dispatchable=${report.dispatchable.length} acOpen=${report.acOpenTotal} acOpenUnknown=${report.acOpenUnknown}\n`);
  for (const r of REASON_PRECEDENCE) {
    if (report.reasons[r] === 0) continue;
    process.stdout.write(`  ${r}: ${report.reasons[r]}\n`);
  }
  for (const b of report.topBlocked) {
    const ac = b.acOpen === null ? "ac=?" : `ac=${b.acOpen}`;
    process.stdout.write(`  - ${b.id} [${b.reason}] ${ac} ${b.detail}\n`);
  }
  if (report.truncated) process.stdout.write(`  … top ${report.top} of ${report.excludedTotal}\n`);
}

export function main(argv) {
  let root = null;
  let tasksDir = null;
  let develop = "develop";
  let top = 10;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      helpExit(USAGE);
    } else if (a === "--json") {
      json = true;
    } else if (a === "--root") {
      root = argv[++i];
    } else if (a.startsWith("--root=")) {
      root = a.slice("--root=".length);
    } else if (a === "--tasks-dir") {
      tasksDir = argv[++i];
    } else if (a.startsWith("--tasks-dir=")) {
      tasksDir = a.slice("--tasks-dir=".length);
    } else if (a === "--develop") {
      develop = argv[++i];
    } else if (a.startsWith("--develop=")) {
      develop = a.slice("--develop=".length);
    } else if (a === "--top") {
      top = Number(argv[++i]);
    } else if (a.startsWith("--top=")) {
      top = Number(a.slice("--top=".length));
    } else {
      process.stderr.write(`ready-pool-starvation: unknown argument: ${a}\n\n${USAGE}\n`);
      return 2;
    }
  }
  if (!Number.isInteger(top) || top < 0) {
    process.stderr.write(`ready-pool-starvation: --top must be a non-negative integer\n\n${USAGE}\n`);
    return 2;
  }
  const repo = root ? path.resolve(root) : repoRoot();
  const report = analyzeStarvation({ tasksDir: tasksDir ? path.resolve(tasksDir) : path.join(repo, "tasks"), root: repo, develop, top });
  if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  else printHuman(report);
  return report.evaluated ? 0 : 3;
}

if (isDirectEntrySafe("ready-pool-starvation")) process.exit(main(process.argv.slice(2)));
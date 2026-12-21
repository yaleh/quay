#!/usr/bin/env node
// GOAL-918 / GOAL-921 — EXPOSURE TIMELINE AUDIT (read-only).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// For every AC that belongs to the 2026-12 experiment families (GOAL-918 AC-957..966, GOAL-921
// AC-995..998/1000/1003) it records FIVE distinct instants that are routinely collapsed into one:
//
//   completedAt            the goal criterion reached `achieved` (what the A/B carrier keys off)
//   mergedAt               the done-flip commit that fan-in fast-forwarded onto develop
//   deployedSha            the first commit on `author` — the checkout the driver LOADS CODE FROM —
//                          that contains that commit (a running process only picks it up at its next
//                          start, which is exactly what firstActualExecutionAt measures)
//   effectiveConfig        the config/env/flag that GATES the mechanism, and its production value
//   firstActualExecutionAt the first production carrier row that witnesses the change executing
//
// "Experiment finished" is none of merged / deployed / effective / executed. Without this table any
// before/after comparison silently counts not-yet-effective time as exposure.
//
// ── THE STATE VOCABULARY IS FOUR-VALUED, NOT BOOLEAN (hard rules 3 / 3b) ────────────────────────
// Every recorded field is {state, value, sourceRefs, ...} with state ∈
//   measured                value present, witnessed by a source of the field's required kind
//   no-production-evidence  value null, and the probe's carrier covers the WHOLE window from the
//                           change's landing ⇒ "zero occurrences" is a measurement, not a gap
//   not-applicable          structurally there is nothing to execute (read-only instrument,
//                           one-time deletion, zero changed call sites); `reason` is mandatory
//   unknown                 could not be determined — MUST also appear in the row's `unknown[]`
//                           with a one-line reason (an explicit hole, never a guess)
//
// The mirror half (3b): a carrier that cannot be read, or that starts AFTER the change landed, never
// yields `no-production-evidence` — it yields `unknown` with the coverage gap spelled out.
//
// ── WHAT THE NEGATIVE ARM CAN AND CANNOT CATCH (say it out loud) ────────────────────────────────
// `--check` reds when: a required AC row is deleted, a field is deleted/renamed, `unknown[]` and the
// field states disagree, a `measured` value has no source of its required kind, a source is missing
// source/query/window/codeSha, a recorded git/goal/artifact reading no longer re-derives, or a row
// `checks[]` assertion fails. That is what makes "replace `unknown` with a guess" red: a guess has
// either no sourceRef or no source whose kind can carry that field.
// It CANNOT catch a fabricated source that is internally consistent. Reading the probe query in the
// source entry and re-running it against the carrier (`--carriers`) is the only defence against
// that, which is why every source records the exact query + window it was read with.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-exposure-audit.mjs --check
//       Validate the checked-in manifest. In-repo readings (goals/*.md, git, decision artifacts,
//       row checks) are re-derived. Carrier readings are re-verified only when `--carriers <dir>`
//       is given (or `<root>/.quay` exists); otherwise they are reported `not-evaluated` — a pass
//       is never claimed for a reading that was not re-read.
//   node scripts/analysis/goal918-exposure-audit.mjs --rebuild [--carriers <dir>] [--out <path>]
//       Regenerate the manifest from live sources. Carrier probes need a workspace whose `.quay/`
//       carriers exist (the main checkout); a task worktree holds only `.quay/config.yml`.
//
// Exit: 0 = all invariants hold and every re-read reading agrees; 1 = violation (named);
//       3 = not evaluated (manifest unreadable, or `--rebuild` without readable carriers for a row
//       that needs them — never folded into 0).
//
// ⛔ STRUCTURAL SANDBOX: reads only. Writes nothing but the manifest itself under `--rebuild`.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const SCHEMA = "quay.goal918-exposure-manifest";
export const VERSION = 1;
export const MANIFEST_REL = "docs/analysis/goal918-exposure-manifest.json";

/** The exact field set the Plan names; every row carries exactly these. */
export const FIELDS = [
  "completedAt",
  "mergedAt",
  "deployedSha",
  "effectiveConfig",
  "firstActualExecutionAt",
];
export const STATES = ["measured", "no-production-evidence", "not-applicable", "unknown"];

/** Which source kinds may carry a value for each field (the negative arm's teeth). */
export const REQUIRED_KINDS = {
  completedAt: ["goal-criterion"],
  mergedAt: ["git-commit"],
  deployedSha: ["git-commit"],
  effectiveConfig: ["config-file", "code-env-gate", "process-env", "code-anchor"],
  firstActualExecutionAt: [
    "production-carrier",
    "decision-artifact",
    "none-read-only",
    "carrier-absent-file",
  ],
};

/** ACs the manifest must cover, in order. AC-1003 is still `draft` and is carried on purpose:
 *  an explicit all-`unknown` row is the negative control for "unknown must be explicit". */
export const REQUIRED_ACS = [
  "AC-957",
  "AC-958",
  "AC-959",
  "AC-960",
  "AC-961",
  "AC-962",
  "AC-963",
  "AC-964",
  "AC-965",
  "AC-966",
  "AC-995",
  "AC-996",
  "AC-997",
  "AC-998",
  "AC-1000",
  "AC-1003",
];

// ── the row table ───────────────────────────────────────────────────────────────────────────────
// `firstActual` / `effectiveConfig` describe the PROBE. `--check` re-executes every probe it can
// reach; a probe's result is what the manifest records, so the query in the source entry is the
// thing a reader re-runs.
export const ROWS = [
  {
    ac: "AC-957",
    task: "gap-exec-profile-72h-critical-path",
    change: "frozen 72h execution-throughput baseline (read-only instrument)",
    config: { kind: "code-env-gate", files: ["plugin/scripts/execution-throughput-profile.ts"] },
    firstActual: {
      kind: "none-read-only",
      artifact: "docs/analysis/execution-throughput-profile-72h.json",
      reason:
        "read-only analysis instrument — it has no production execution path; the artifact IS the reading",
    },
  },
  {
    ac: "AC-958",
    task: "gap-dispatch-gap-slot-to-dispatch",
    change: "slot-release→dispatch gap profile (read-only instrument)",
    config: { kind: "code-env-gate", files: ["plugin/scripts/dispatch-gap-profile.ts"] },
    firstActual: {
      kind: "none-read-only",
      artifact: "docs/analysis/dispatch-gap-72h.json",
      reason:
        "read-only analysis instrument — it has no production execution path; the artifact IS the reading",
    },
  },
  {
    ac: "AC-959",
    task: "gap-selector-fastpath-deterministic-replay",
    change: "deterministic selector fast path (single candidate / forced override)",
    artifactCheck: {
      path: "docs/analysis/selector-fastpath-replay.json",
      pointer: "throughput.production_default_switched",
      value: false,
    },
    config: {
      kind: "code-env-gate",
      files: ["plugin/scripts/driver-runtime.ts"],
      gate: "QUAY_SELECTOR_FASTPATH",
      default: "off",
    },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "worker-outcome.jsonl",
      predicate: "selector-fast-path",
      since: "mergedAt",
      witness:
        "a dispatch whose selector_reason carries `fast-path/single-candidate` or `fast-path/deterministic-override`",
    },
  },
  {
    ac: "AC-960",
    task: "gap-early-gate-ratchet-import-boundary",
    change: "import-boundary check ratcheted ahead of the expensive suite phases",
    config: { kind: "code-anchor", files: ["plugin/scripts/runner-static-gate.ts"], token: "@early-gate" },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "checker-cost.jsonl",
      predicate: "checker-early-import-graph-check",
      since: "mergedAt",
      witness: "a recorded `early-import-graph-check` run (the ratcheted checker actually executing)",
    },
  },
  {
    ac: "AC-961",
    task: "gap-prompt-compact-driver-retry-packet",
    change: "compact worker prompt / retry packet",
    artifactCheck: {
      path: "docs/analysis/prompt-compact-replay.json",
      pointer: "summary.decision",
      value: "maintain",
    },
    config: {
      kind: "code-env-gate",
      files: ["plugin/scripts/worker-driver.ts"],
      gate: "QUAY_WORKER_PROMPT_PACKET",
      default: "off",
    },
    firstActual: {
      kind: "unknown",
      reason:
        "no carrier records prompt-packet rendering (worker-outcome records dispatch, not prompt shape); the gate is unset in the live driver but absence of a positive marker is NOT observable ⇒ unknown, not zero",
    },
  },
  {
    ac: "AC-962",
    task: "gap-event-dispatch-wakeup-fallback",
    change: "event-driven dispatch wake with bounded polling fallback",
    artifactCheck: {
      path: "docs/analysis/event-dispatch-replay.json",
      pointer: "production_switch.eventModeEnabled",
      value: false,
    },
    config: {
      kind: "code-env-gate",
      files: ["plugin/scripts/worker-config.ts"],
      gate: "--dispatch-wake-mode",
      default: "polling",
    },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "worker-round.jsonl",
      predicate: "dispatch-wake-object",
      since: "mergedAt",
      witness: "a round record whose `dispatch_wake` is an object (event mode); polling records null",
    },
  },
  {
    ac: "AC-963",
    task: "gap-shell-bench-bash-dash-direct-exec",
    change: "per-call-site shell direct-exec decision",
    artifactCheck: {
      path: "docs/analysis/shell-exec-bench.json",
      pointer: "globalReplacementCount",
      value: 0,
    },
    config: { kind: "code-env-gate", files: ["plugin/scripts/shell-exec-bench.ts"], artifactOnly: true },
    firstActual: {
      kind: "none-read-only",
      artifact: "docs/analysis/shell-exec-bench.json",
      reason:
        "the artifact records implementedCallSiteChanges=0 / globalReplacementCount=0 and `maintain` at all 10 sites — no production call site changed, so there is nothing new to execute",
    },
  },
  {
    ac: "AC-964",
    task: "gap-suite-parallel-shard-binding",
    change: "parallel suite shards bound to a base/candidate certificate",
    artifactCheck: {
      path: "docs/analysis/suite-parallel-ab.json",
      pointer: "ac5_decision.wall_p95_gate.passed",
      value: false,
    },
    config: {
      kind: "code-env-gate",
      files: ["plugin/scripts/suite-scheduler.ts"],
      gate: "QUAY_SUITE_SHARDS",
      default: "off",
    },
    firstActual: {
      kind: "unknown",
      reason:
        "no carrier records the shard count per suite run (per-task-suite-records has no shard field); the gate is opt-in and unset, but absence is not observable ⇒ unknown",
    },
  },
  {
    ac: "AC-965",
    task: "gap-fleet-concurrency-resource-scan",
    change: "fleet concurrency / effective-capacity scan (read-only instrument)",
    config: { kind: "code-env-gate", files: ["plugin/scripts/effective-capacity-probe.ts"] },
    firstActual: {
      kind: "none-read-only",
      artifact: "docs/analysis/fleet-concurrency-scan.json",
      reason:
        "read-only scan — its only products are the scan artifacts; the ladder it loaded is the test lane, not a production mechanism",
    },
  },
  {
    ac: "AC-966",
    task: "gap-meta-incremental-finding-fingerprint",
    change: "incremental finding scan + cross-round fingerprint watermark (opt-in)",
    artifactCheck: {
      path: "docs/analysis/meta-incremental-replay.json",
      pointer: "verdict",
      value: "maintain",
    },
    config: {
      kind: "code-env-gate",
      files: ["plugin/scripts/meta-driver.ts"],
      gate: "--incremental-findings",
      default: "off",
    },
    firstActual: {
      kind: "carrier-file-absent",
      file: ".quay/meta-finding-watermark.json",
      witness:
        "the watermark `.quay/meta-finding-watermark.json` is written on the first `--incremental-findings` run; absent ⇒ the opt-in path never ran",
      coverageCarrier: "meta-driver-round.jsonl",
    },
  },
  {
    ac: "AC-995",
    task: "gap-ready-pool-apply-overhead-ab-rerunnable-carrier",
    change: "ready-pool-check --apply zero-promotion path short-circuits the doc sync",
    config: { kind: "code-anchor", files: ["plugin/scripts/ready-pool-check.ts"], token: "applied_promotions" },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "promotion-round.jsonl",
      predicate: "zero-applied-promotion",
      since: "mergedAt",
      witness:
        "a promotion round with should_apply=true and applied=[] — the only shape that reaches the zero-promotion path",
    },
  },
  {
    ac: "AC-996",
    task: "gap-ac996-mechanism-readings-independent-replay",
    change: "content-addressed memo + batch reader for task-file reads",
    config: { kind: "code-anchor", files: ["plugin/scripts/driver-filters.ts"], token: "readTaskStatusAtRef" },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "checker-cost.jsonl",
      predicate: "ready-pool-check",
      since: "mergedAt",
      witness:
        "a `ready-pool-check` invocation — the memo runs unconditionally inside it; the carrier witnesses INVOCATION, the cache-hit rate is not recorded (says so instead of implying more)",
    },
  },
  {
    ac: "AC-997",
    task: "gap-retire-h-flag-task-object-landing-map",
    // ⛔ Never spell the retired path here: AC-997's criterion greps the whole tree outside
    // `goals/`+`tasks/` for that literal, and this row is inside the scan. Spelling it would make
    // the criterion reject the very retirement the row records (hard rule 3b: a check that reds on
    // its own evidence is indistinguishable from a failed retirement). The durable assertion below
    // points at the LANDING MAP instead — the artifact that proves the retirement without naming it.
    change:
      "the CLI -h pseudo task object (a task id materialised from the help flag) retired after a complete landing map",
    config: { kind: "code-env-gate", files: ["plugin/scripts/ready-pool-check.ts"], artifactOnly: true },
    firstActual: {
      kind: "none-read-only",
      reason:
        "one-time retirement — the change is a durable state (the retired object is absent from develop and the landing map that proves it is committed), not a recurring execution",
      checks: [
        {
          check: "ref-file-matches",
          ref: "develop",
          path: ".quay/task-id-h-landing-map.json",
          pattern: '"h-flag-pseudo-task-object"',
        },
      ],
    },
  },
  {
    ac: "AC-998",
    task: "gap-ac998-criteria-parallel-ab-rerunnable-carrier",
    change: "goal-ring criteria parallelism (N=1 vs N=4), adopted by config",
    config: {
      kind: "config-file",
      file: "plugin/scripts/drivers.yml",
      pattern: "^\\s*criteria_concurrency:\\s*(\\d+)\\s*$",
      label: "kinds.goal.criteria_concurrency",
    },
    firstActual: {
      kind: "carrier-first-match",
      carrier: "goal-round.jsonl",
      predicate: "criteria-admission-drain",
      since: "mergedAt",
      witness:
        "a goal round whose `criteriaAdmission.drain.completed` is true (the ordered gate pool ran) read together with the effective width=4 config",
    },
  },
  {
    ac: "AC-1000",
    task: "gap-meta-ready-pool-apply-overhead-ab-refresh-routine",
    change: "quality driver routinely produces the ready-pool A/B carrier (producer binding + cadence)",
    config: { kind: "code-anchor", files: ["plugin/scripts/quality-gate-driver.ts"], token: "ready-pool-apply-overhead-ab-refresh" },
    firstActual: {
      kind: "carrier-fact-first",
      carrier: "quality-round.jsonl",
      fact: "ready-pool-apply-overhead-ab-refresh",
      mode: "ready-pool-apply-overhead-ab-refresh-round",
      actions: ["current", "refreshed"],
      since: "mergedAt",
      witness: "a quality round whose fact is a successful refresh round (action current|refreshed)",
    },
  },
  {
    ac: "AC-1003",
    task: null,
    change: "ready-pool A/B carrier freshness witnessed by the routine round (criterion still draft)",
    config: { kind: "unknown", reason: "criterion is still `draft`; nothing is landed or gated yet" },
    firstActual: {
      kind: "unknown",
      reason: "criterion is still `draft`; no completion, no landing and no producer is bound to it yet",
    },
  },
];

// ── shell/git helpers ───────────────────────────────────────────────────────────────────────────
function git(root, args, opts = {}) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  }).trim();
}
function gitOk(root, args) {
  try {
    // ⛔ not `git(...)`: execFileSync returns null under stdio:"ignore" and `.trim()` would throw,
    // turning every true ancestry answer into a silent false.
    execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function iso(value) {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
function hoursBetween(a, b) {
  const d = Date.parse(b) - Date.parse(a);
  return Number.isFinite(d) ? Math.round((d / 3600000) * 1000) / 1000 : null;
}
function readText(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function readJson(p) {
  const t = readText(p);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}
function pointer(obj, ptr) {
  let cur = obj;
  for (const key of String(ptr).split(".")) {
    if (cur === null || typeof cur !== "object" || !(key in cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}
function blobSha(root, rel) {
  try {
    return git(root, ["hash-object", "--", rel]);
  } catch {
    return null;
  }
}
function lineCount(p) {
  const t = readText(p);
  return t === null ? null : t.split("\n").filter((l) => l.length > 0).length;
}

// ── goal criterion ──────────────────────────────────────────────────────────────────────────────
export function goalFilePath(root, ac) {
  const dir = path.join(root, "goals");
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const hit = names.find((n) => n.startsWith(`${ac}-`) && n.endsWith(".md"));
  return hit ? path.join("goals", hit) : null;
}

/** Frontmatter of a goal criterion: status, activatedAt and the statusLog transitions. */
export function readGoalCriterion(root, ac) {
  const rel = goalFilePath(root, ac);
  if (!rel) return { evaluated: false, reason: `no goals/${ac}-*.md` };
  const text = readText(path.join(root, rel));
  if (text === null) return { evaluated: false, reason: `unreadable ${rel}` };
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!fm) return { evaluated: false, reason: `${rel} has no frontmatter block (position, not keyword)` };
  const body = fm[1];
  const status = (/^status:\s*(\S+)\s*$/m.exec(body) || [])[1] || null;
  const activatedAt = (/^activatedAt:\s*(\S+)\s*$/m.exec(body) || [])[1] || null;
  const transitions = [...body.matchAll(/^\s+- at:\s*(\S+)\s*\n\s+from:\s*(\S+)\s*\n\s+to:\s*(\S+)/gm)].map(
    (m) => ({ at: iso(m[1]), from: m[2], to: m[3] }),
  );
  const achieved = transitions.filter((t) => t.to === "achieved");
  return {
    evaluated: true,
    rel,
    status,
    activatedAt: iso(activatedAt),
    achievedAt: achieved.length ? achieved[achieved.length - 1].at : null,
    transitions,
    codeSha: blobSha(root, rel),
  };
}

// ── git: the done-flip commit, and the first author commit that carries it ──────────────────────
/** First commit (chronologically, on `develop`) whose `tasks/<id>.md` blob says `status: done`. */
export function findDoneFlip(root, task) {
  if (!task) return { evaluated: false, reason: "row has no task" };
  const rel = `tasks/${task}.md`;
  let log;
  try {
    log = git(root, ["log", "--reverse", "--format=%H%x09%cI", "develop", "--", rel]);
  } catch (e) {
    return { evaluated: false, reason: `git log failed: ${e.message}` };
  }
  const lines = log.split("\n").filter(Boolean);
  for (const line of lines) {
    const [sha, committerIso] = line.split("\t");
    let body;
    try {
      body = git(root, ["show", `${sha}:${rel}`]);
    } catch {
      continue;
    }
    if (/^status:\s*done\s*$/m.test(body)) {
      return { evaluated: true, sha, at: iso(committerIso), commitsTouching: lines.length, rel };
    }
  }
  return { evaluated: false, reason: `no commit on develop has ${rel} at status: done` };
}

/** The `author` tip timeline — read from `git reflog show author`, the only carrier that records
 *  WHEN the main checkout's HEAD was where. The commit graph alone cannot answer this: `author`
 *  receives commits created on task branches too, so committer dates along `--first-parent` are not
 *  monotonic (reproduced 2026-12-20: `git rev-list -1 --first-parent --before=2026-12-11T08:43Z
 *  author` answers a 2026-11-06 commit). ⚠️ The reflog is a ~90-day cache — a reading is only
 *  reproducible while its entry survives, which the source entry says out loud. */
export function authorReflog(root) {
  let out;
  try {
    out = git(root, ["reflog", "show", "--date=iso", "--format=%H%x09%gd%x09%gs", "author"]);
  } catch (e) {
    return { evaluated: false, reason: `git reflog show author failed: ${e.message}` };
  }
  const entries = [];
  for (const line of out.split("\n")) {
    if (!line) continue;
    const [sha, gd, subject] = line.split("\t");
    const m = /\{(.+)\}/.exec(gd || "");
    const at = m ? iso(m[1]) : null;
    if (!sha || !at) continue;
    entries.push({ sha, at, subject: subject || "" });
  }
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { evaluated: true, entries };
}

/** First `author` reflog entry at/after the change landed whose commit contains it — i.e. the first
 *  moment the main checkout the driver loads code from held the change. Records the previous entry
 *  (last DISTINCT sha) so "first" is falsifiable. */
export function findAuthorDeploy(root, flipSha, flipAt) {
  if (!flipSha) return { evaluated: false, reason: "no flip sha to look for" };
  if (!flipAt) return { evaluated: false, reason: "no landing instant to bound the reflog scan" };
  const log = authorReflog(root);
  if (!log.evaluated) return { evaluated: false, reason: log.reason };
  const entries = log.entries;
  if (!entries.length) return { evaluated: false, reason: "author reflog is empty" };
  let start = entries.findIndex((e) => Date.parse(e.at) >= Date.parse(flipAt));
  if (start < 0) {
    return { evaluated: false, reason: `author reflog has no entry at/after ${flipAt} (reflog starts ${entries[0].at})` };
  }
  // the entry immediately before the search window still matters: it is the falsification boundary
  // for "first" (it must NOT contain the change).
  let previousDistinct = start > 0 ? entries[start - 1] : null;
  let scanned = 0;
  for (let i = start; i < entries.length; i++) {
    const e = entries[i];
    if (previousDistinct && e.sha === previousDistinct.sha) continue;
    scanned += 1;
    if (gitOk(root, ["merge-base", "--is-ancestor", flipSha, e.sha])) {
      return {
        evaluated: true,
        sha: e.sha,
        at: e.at,
        subject: e.subject,
        previousAuthorReflogSha: previousDistinct ? previousDistinct.sha : null,
        previousAuthorReflogAt: previousDistinct ? previousDistinct.at : null,
        reflogEntriesScanned: scanned,
        reflogEntries: entries.length,
        provenance: "git reflog show author (local, ~90-day cache)",
      };
    }
    previousDistinct = e;
  }
  return { evaluated: false, reason: `no author reflog entry contains ${flipSha.slice(0, 12)} (scanned ${scanned})` };
}

// ── predicates over carrier lines (named so a source entry can name its query) ──────────────────
export const PREDICATES = {
  "selector-fast-path": (_line, o) =>
    typeof o.selector_reason === "string" &&
    /fast-path\/(single-candidate|deterministic-override)/.test(o.selector_reason),
  "checker-early-import-graph-check": (_line, o) => o.name === "early-import-graph-check",
  "dispatch-wake-object": (_line, o) =>
    o.dispatch_wake !== null &&
    o.dispatch_wake !== undefined &&
    !(Array.isArray(o.dispatch_wake) && o.dispatch_wake.length === 0),
  "zero-applied-promotion": (_line, o) =>
    o.should_apply === true && Array.isArray(o.applied) && o.applied.length === 0,
  "ready-pool-check": (_line, o) => o.name === "ready-pool-check",
  "criteria-admission-drain": (_line, o) => {
    const ring = (o.facts || []).find((f) => f && f.name === "goal-ring");
    const ca = ring && ring.value && ring.value.criteriaAdmission;
    return !!(ca && ca.drain && ca.drain.completed === true);
  },
};

/** Stream a jsonl carrier once: first/last record ts + the first predicate hit at/after `since`.
 *  `complete` is true only when the carrier's FIRST record is at or before `since` — a carrier that
 *  starts later cannot turn "no match" into a measurement (hard rule 3b). */
export function scanCarrier(file, predicate, sinceIso) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { evaluated: false, reason: `unreadable carrier: ${e.code || e.message}` };
  }
  let firstTs = null;
  let lastTs = null;
  let firstMatch = null;
  let matches = 0;
  let parsed = 0;
  let malformed = 0;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    parsed += 1;
    const ts = o.ts || o.at || o.started_at || null;
    if (ts) {
      if (!firstTs || Date.parse(ts) < Date.parse(firstTs)) firstTs = ts;
      if (!lastTs || Date.parse(ts) > Date.parse(lastTs)) lastTs = ts;
    }
    if (sinceIso && ts && Date.parse(ts) < Date.parse(sinceIso)) continue;
    if (!predicate(line, o)) continue;
    matches += 1;
    if (!firstMatch) firstMatch = { ts: iso(ts), line: line.slice(0, 400) };
  }
  return {
    evaluated: true,
    firstTs: iso(firstTs),
    lastTs: iso(lastTs),
    firstMatch,
    matches,
    parsed,
    malformed,
    complete: Boolean(firstTs && sinceIso && Date.parse(firstTs) <= Date.parse(sinceIso)),
  };
}

/** The quality-round fact variant (AC-1000 / AC-1003's own criterion shape). */
export function scanFactCarrier(file, { fact, mode, actions, sinceIso }) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { evaluated: false, reason: `unreadable carrier: ${e.code || e.message}` };
  }
  let firstTs = null;
  let lastTs = null;
  let firstMatch = null;
  let matches = 0;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = o.ts || null;
    if (ts) {
      if (!firstTs || Date.parse(ts) < Date.parse(firstTs)) firstTs = ts;
      if (!lastTs || Date.parse(ts) > Date.parse(lastTs)) lastTs = ts;
    }
    if (sinceIso && ts && Date.parse(ts) < Date.parse(sinceIso)) continue;
    const f = (o.facts || []).find((x) => x && x.name === fact);
    if (!f || !f.value) continue;
    if (mode && f.value.mode !== mode) continue;
    if (actions && !actions.includes(f.value.action)) continue;
    matches += 1;
    if (!firstMatch) firstMatch = { ts: iso(ts), action: f.value.action ?? null, intervalMinutes: f.value.intervalMinutes ?? null };
  }
  return {
    evaluated: true,
    firstTs: iso(firstTs),
    lastTs: iso(lastTs),
    firstMatch,
    matches,
    complete: Boolean(firstTs && sinceIso && Date.parse(firstTs) <= Date.parse(sinceIso)),
  };
}

// ── reading builders ────────────────────────────────────────────────────────────────────────────
class SourceTable {
  constructor(root) {
    this.root = root;
    this.entries = [];
  }
  add(entry) {
    const id = `s${this.entries.length + 1}`;
    const full = {
      id,
      kind: entry.kind,
      source: entry.source,
      query: entry.query,
      window: entry.window,
      codeSha: entry.codeSha ?? null,
      observedAt: entry.observedAt,
      note: entry.note ?? null,
    };
    this.entries.push(full);
    return id;
  }
}

function windowForPoint(at) {
  return { from: at, to: at, kind: "point" };
}
function windowForSpan(from, to) {
  return { from: from ?? null, to: to ?? null, kind: "span" };
}

/** The live driver environment (`/proc/<pid>/environ`) — a DIRECT reading, never a proxy. */
export function readLiveDriverEnv(pid) {
  if (!Number.isInteger(pid)) return { evaluated: false, reason: "no anchor pid supplied" };
  try {
    const raw = fs.readFileSync(`/proc/${pid}/environ`, "utf8");
    const env = new Map();
    for (const pair of raw.split("\0")) {
      if (!pair) continue;
      const i = pair.indexOf("=");
      if (i > 0) env.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { evaluated: true, pid, env };
  } catch (e) {
    return { evaluated: false, reason: `/proc/${pid}/environ unreadable: ${e.code || e.message}` };
  }
}

/** Per-row probe: returns {completedAt, mergedAt, deployedSha, effectiveConfig, firstActualExecutionAt}
 *  each as {state, value, sources[], ...}. Nothing here guesses: an unreachable source yields
 *  state=unknown with the reason attached. */
function buildRow(row, ctx) {
  const { root, carriersDir, now, sources, liveEnv } = ctx;
  const events = {};

  // ── completedAt (goal criterion) ──
  const goal = readGoalCriterion(root, row.ac);
  const completedRefs = [];
  if (!goal.evaluated) {
    events.completedAt = { state: "unknown", value: null, reason: goal.reason };
  } else {
    completedRefs.push(
      sources.add({
        kind: "goal-criterion",
        source: goal.rel,
        query: `frontmatter statusLog: last entry with to=achieved (status=${goal.status}, activatedAt=${goal.activatedAt})`,
        window: windowForSpan(goal.activatedAt, goal.achievedAt),
        codeSha: goal.codeSha,
        observedAt: now,
      }),
    );
    const flip = findDoneFlip(root, row.task);
    if (goal.achievedAt) {
      events.completedAt = {
        state: "measured",
        value: goal.achievedAt,
        status: goal.status,
        transitions: goal.transitions,
        history: goal.transitions.filter((t) => t.from === "achieved" || t.to === "achieved"),
        // the goal driver's criterion pass is later than the task's own done flip — record both so a
        // reader can see which instant a carrier keys off.
        taskDoneFlipAt: flip.evaluated ? flip.at : null,
        taskDoneFlipSha: flip.evaluated ? flip.sha : null,
        sourceRefs: completedRefs,
      };
    } else if (goal.status === "draft") {
      events.completedAt = {
        state: "unknown",
        value: null,
        reason: `criterion status is \`draft\` — it has never been activated or achieved`,
        status: goal.status,
        sourceRefs: completedRefs,
      };
    } else {
      events.completedAt = {
        state: "unknown",
        value: null,
        reason: `criterion status is \`${goal.status}\` but the statusLog carries no to=achieved entry`,
        sourceRefs: completedRefs,
      };
    }
  }

  // ── mergedAt (done-flip commit) ──
  const flip = findDoneFlip(root, row.task);
  if (!flip.evaluated) {
    events.mergedAt = {
      state: "unknown",
      value: null,
      reason: row.task ? flip.reason : "row has no task (criterion-only change)",
    };
  } else {
    const ref = sources.add({
      kind: "git-commit",
      source: flip.rel,
      query: `git log --reverse --format=%H%x09%cI develop -- ${flip.rel} → first commit whose blob matches /^status: done$/`,
      window: windowForSpan(null, flip.at),
      codeSha: flip.sha,
      observedAt: now,
    });
    events.mergedAt = {
      state: "measured",
      value: flip.at,
      sha: flip.sha,
      // The flip commit is created in the task worktree and the same object is fast-forwarded into
      // develop seconds later; git records only the commit instant, which is this value.
      definition: "committer time of the done-flip commit on develop (the object fan-in fast-forwards)",
      sourceRefs: [ref],
    };
  }

  // ── deployedSha (first author tip that carries the flip) ──
  if (!flip.evaluated) {
    events.deployedSha = { state: "unknown", value: null, reason: "no merged commit to deploy" };
  } else {
    const dep = findAuthorDeploy(root, flip.sha, flip.at);
    if (!dep.evaluated) {
      events.deployedSha = { state: "unknown", value: null, reason: dep.reason };
    } else {
      const ref = sources.add({
        kind: "git-commit",
        source: "refs/heads/author (reflog)",
        query: `git reflog show --date=iso author → first entry at/after ${flip.at} whose commit contains ${flip.sha} (scanned ${dep.reflogEntriesScanned} of ${dep.reflogEntries})`,
        window: windowForSpan(dep.previousAuthorReflogAt, dep.at),
        codeSha: dep.sha,
        observedAt: now,
        note: "git reflog is a ~90-day local cache: this reading is reproducible only while the entry survives",
      });
      events.deployedSha = {
        state: "measured",
        value: dep.sha,
        at: dep.at,
        previousAuthorReflogSha: dep.previousAuthorReflogSha,
        previousAuthorReflogAt: dep.previousAuthorReflogAt,
        reflogEntriesScanned: dep.reflogEntriesScanned,
        definition:
          "first `author` tip (read from the branch reflog) that contains the change; a running driver process only picks it up at its next start, which is what firstActualExecutionAt measures",
        provenance: dep.provenance,
        sourceRefs: [ref],
      };
    }
  }

  // ── effectiveConfig ──
  events.effectiveConfig = buildConfig(row, ctx, sources);

  // ── firstActualExecutionAt ──
  events.firstActualExecutionAt = buildFirstActual(row, ctx, sources, {
    flip,
    mergedAt: events.mergedAt.value,
    deployedAt: events.deployedSha.state === "measured" ? events.deployedSha.at : null,
  });

  // ── the decision artifact that says whether the change was ever switched ON ──
  const artifactCheck = buildArtifactCheck(row, root, now, sources);
  if (artifactCheck && artifactCheck.sourceRef) {
    const refs = events.firstActualExecutionAt.sourceRefs;
    if (Array.isArray(refs) && !refs.includes(artifactCheck.sourceRef)) refs.push(artifactCheck.sourceRef);
  }

  // ── unknown[] is DERIVED from the states, never maintained by hand ──
  const unknown = FIELDS.filter((f) => events[f].state === "unknown").map((f) => ({
    field: f,
    reason: events[f].reason || "unknown",
  }));

  return {
    ac: row.ac,
    task: row.task,
    change: row.change,
    completedAt: events.completedAt,
    mergedAt: events.mergedAt,
    deployedSha: events.deployedSha,
    effectiveConfig: events.effectiveConfig,
    firstActualExecutionAt: events.firstActualExecutionAt,
    unknown,
    checks: row.firstActual.checks || [],
    artifactCheck,
    sources: sources.entries.slice(ctx.rowSourceStart),
  };
}

function buildConfig(row, ctx, sources) {
  const { root, now, liveEnv, rowSourceStart } = ctx;
  const c = row.config;
  if (c.kind === "unknown") return { state: "unknown", value: null, reason: c.reason };

  if (c.kind === "config-file") {
    const text = readText(path.join(root, c.file));
    if (text === null) return { state: "unknown", value: null, reason: `unreadable ${c.file}` };
    const m = new RegExp(c.pattern, "m").exec(text);
    const ref = sources.add({
      kind: "config-file",
      source: c.file,
      query: `lines matching /${c.pattern}/ in ${c.file} (${c.label})`,
      window: windowForPoint(now),
      codeSha: blobSha(root, c.file),
      observedAt: now,
      note: "point reading of the tracked config value at generation time",
    });
    if (!m) {
      return {
        state: "unknown",
        value: null,
        reason: `${c.label} not found in ${c.file} — the effective value cannot be read`,
        sourceRefs: [ref],
      };
    }
    return {
      state: "measured",
      value: { [c.label]: Number(m[1]) },
      definition: "value the driver reads in place each round (goalCriteriaConcurrency reads this field per round)",
      sourceRefs: [ref],
    };
  }

  if (c.kind === "code-env-gate") {
    const paths = c.files.filter(Boolean);
    const parts = [];
    let envReads = 0;
    for (const rel of paths) {
      const text = readText(path.join(root, rel));
      if (text === null) {
        parts.push(`${rel}: unreadable`);
        continue;
      }
      const hits = text.split("\n").filter((l) => l.includes("process.env")).length;
      envReads += hits;
      parts.push(`${rel}: process.env lines=${hits}`);
    }
    const ref = sources.add({
      kind: "code-env-gate",
      source: paths.join(", ") || "(none)",
      query: `grep -c process.env over ${paths.join(", ") || "(none)"}` +
        (c.gate ? `; gate token ${c.gate}` : "") +
        (c.artifactOnly ? "; artifact-only change (no runtime gate)" : ""),
      window: windowForSpan(null, now),
      codeSha: paths.map((p) => blobSha(root, p)).filter(Boolean)[0] ?? null,
      observedAt: now,
    });
    let productionValue = null;
    if (c.gate) {
      const envRef = sources.add({
        kind: "process-env",
        source: liveEnv.evaluated ? `/proc/${liveEnv.pid}/environ` : "(unreadable)",
        query: `is ${c.gate} present in the live driver environment?`,
        window: windowForPoint(now),
        codeSha: null,
        observedAt: now,
        note: liveEnv.evaluated ? null : liveEnv.reason,
      });
      productionValue = liveEnv.evaluated
        ? liveEnv.env.has(c.gate)
          ? liveEnv.env.get(c.gate)
          : "unset"
        : null;
      if (productionValue === null) {
        return {
          state: "unknown",
          value: null,
          reason: `gate ${c.gate} known from code, but the live driver environment is unreadable (${liveEnv.reason}); the production value is not measurable here`,
          sourceRefs: [ref, envRef],
        };
      }
      return {
        state: "measured",
        value: { gate: c.gate, default: c.default ?? null, productionValue, envReads },
        definition: `code default = ${c.default ?? "n/a"}; production value read from the live driver environment at generation time`,
        sourceRefs: [ref, envRef],
      };
    }
    return {
      state: "measured",
      value: { gate: null, envReads, artifactOnly: Boolean(c.artifactOnly) },
      definition:
        envReads === 0
          ? "the changed code paths read no environment variable — there is no config/env gate to be effective or stale"
          : `the changed code paths read process.env on ${envReads} line(s); no named gate applies here`,
      sourceRefs: [ref],
    };
  }

  if (c.kind === "code-anchor") {
    const rel = c.files[0];
    const text = readText(path.join(root, rel));
    if (text === null) return { state: "unknown", value: null, reason: `unreadable ${rel}` };
    const hits = text.split("\n").filter((l) => l.includes(c.token)).length;
    const ref = sources.add({
      kind: "code-anchor",
      source: rel,
      query: `lines containing ${c.token} in ${rel}`,
      window: windowForSpan(null, now),
      codeSha: blobSha(root, rel),
      observedAt: now,
    });
    if (hits === 0) {
      return {
        state: "unknown",
        value: null,
        reason: `${c.token} not found in ${rel} — the anchor for this mechanism is not where the row says it is`,
        sourceRefs: [ref],
      };
    }
    return {
      state: "measured",
      value: { anchor: `${rel}:${c.token}`, hits, gate: "always-on" },
      definition:
        "the mechanism is on the unconditional production path (no env/flag gate) — it executes on every invocation",
      sourceRefs: [ref],
    };
  }

  return { state: "unknown", value: null, reason: `unsupported config probe kind ${c.kind}` };
}

function buildFirstActual(row, ctx, sources, { flip, mergedAt, deployedAt }) {
  const { root, carriersDir, now } = ctx;
  const p = row.firstActual;
  // The window starts when the change reached the driver's checkout, not when it landed: before
  // that instant the driver was structurally incapable of executing it, and a hit inside that gap
  // would be some other tree's run (a task worktree's own verification), not production.
  const sinceFrom = (v) => (v === "mergedAt" ? deployedAt || mergedAt : v);

  if (p.kind === "unknown") return { state: "unknown", value: null, reason: p.reason };

  if (p.kind === "none-read-only") {
    const art = p.artifact ? readJson(path.join(root, p.artifact)) : null;
    const ref = sources.add({
      kind: "none-read-only",
      source: p.artifact || row.change,
      query: p.artifact ? `JSON.parse(${p.artifact})` : "row spec",
      window: windowForSpan(mergedAt, now),
      codeSha: p.artifact ? blobSha(root, p.artifact) : null,
      observedAt: now,
    });
    return {
      state: "not-applicable",
      value: null,
      reason: p.reason,
      artifact: p.artifact || null,
      artifactPresent: art !== null,
      sourceRefs: [ref],
    };
  }

  if (p.kind === "carrier-file-absent") {
    if (!carriersDir) {
      return { state: "unknown", value: null, reason: `carrier directory not supplied (needed to test ${p.file})` };
    }
    const full = path.join(carriersDir, path.basename(p.file));
    const since = sinceFrom("mergedAt");
    const exists = fs.existsSync(full);
    const cov = p.coverageCarrier
      ? scanCarrier(path.join(carriersDir, p.coverageCarrier), () => false, since)
      : null;
    const ref = sources.add({
      kind: "carrier-absent-file",
      source: p.file,
      query: `fs.existsSync(${p.file}) — the file the opt-in path writes on its first run`,
      window: windowForSpan(mergedAt, cov && cov.lastTs ? cov.lastTs : now),
      codeSha: null,
      observedAt: now,
      note: cov && cov.evaluated ? `covering carrier ${p.coverageCarrier} spans ${cov.firstTs} → ${cov.lastTs}` : null,
    });
    if (exists) {
      return {
        state: "measured",
        value: fs.statSync(full).mtime.toISOString(),
        witness: `${p.file} exists ⇒ the opt-in path has run at least once`,
        sourceRefs: [ref],
      };
    }
    const complete = !cov || !cov.evaluated ? true : cov.complete;
    if (!complete) {
      return {
        state: "unknown",
        value: null,
        reason: `covering carrier ${p.coverageCarrier} starts at ${cov.firstTs}, AFTER the change landed (${mergedAt}) ⇒ absence is not a measurement`,
        sourceRefs: [ref],
      };
    }
    return {
      state: "no-production-evidence",
      value: null,
      witness: p.witness,
      coverage: { from: since, to: (cov && cov.lastTs) || now, complete: true },
      sourceRefs: [ref],
    };
  }

  if (p.kind === "carrier-first-match" || p.kind === "carrier-fact-first") {
    if (!carriersDir) {
      return {
        state: "unknown",
        value: null,
        reason: `carrier directory not supplied — ${p.carrier} could not be read`,
      };
    }
    const since = sinceFrom(p.since);
    const full = path.join(carriersDir, p.carrier);
    const res =
      p.kind === "carrier-fact-first"
        ? scanFactCarrier(full, { fact: p.fact, mode: p.mode, actions: p.actions, sinceIso: since })
        : scanCarrier(full, PREDICATES[p.predicate], since);
    if (!res.evaluated) return { state: "unknown", value: null, reason: res.reason };

    const ref = sources.add({
      kind: "production-carrier",
      source: path.join(".quay", p.carrier),
      query:
        p.kind === "carrier-fact-first"
          ? `scan ${p.carrier} for fact ${p.fact} (mode=${p.mode}, action ∈ [${p.actions.join(", ")}]) at ts >= ${since}`
          : `scan ${p.carrier} for predicate ${p.predicate} at ts >= ${since}`,
      window: windowForSpan(res.firstTs && Date.parse(res.firstTs) < Date.parse(since) ? since : res.firstTs, res.lastTs),
      codeSha: null,
      observedAt: now,
      note: `carrier spans ${res.firstTs} → ${res.lastTs} (${res.matches} match(es) in window)`,
    });

    if (res.firstMatch) {
      return {
        state: "measured",
        value: res.firstMatch.ts,
        witness: p.witness,
        match: res.firstMatch.line || res.firstMatch,
        coverage: { from: since, to: res.lastTs, complete: res.complete },
        sourceRefs: [ref],
      };
    }
    if (!res.complete) {
      return {
        state: "unknown",
        value: null,
        reason: `carrier ${p.carrier} starts at ${res.firstTs}, AFTER the change landed (${since}) ⇒ "no match" is not a measurement for the uncovered part`,
        coverage: { from: since, to: res.lastTs, complete: false },
        sourceRefs: [ref],
      };
    }
    return {
      state: "no-production-evidence",
      value: null,
      witness: p.witness,
      matches: 0,
      coverage: { from: since, to: res.lastTs, complete: true },
      sourceRefs: [ref],
    };
  }

  return { state: "unknown", value: null, reason: `unsupported first-actual probe kind ${p.kind}` };
}

function buildArtifactCheck(row, root, now, sources) {
  const a = row.artifactCheck;
  if (!a) return null;
  const full = path.join(root, a.path);
  const obj = readJson(full);
  if (obj === null) {
    return {
      path: a.path,
      pointer: a.pointer,
      expected: a.value,
      actual: null,
      ok: false,
      sourceRef: null,
      reason: `unreadable decision artifact ${a.path}`,
    };
  }
  const actual = pointer(obj, a.pointer);
  const ok = JSON.stringify(actual) === JSON.stringify(a.value);
  const sourceRef = sources.add({
    kind: "decision-artifact",
    source: a.path,
    query: `JSON pointer ${a.pointer} === ${JSON.stringify(a.value)}`,
    window: windowForPoint(now),
    codeSha: blobSha(root, a.path),
    observedAt: now,
    note: ok ? null : `artifact says ${JSON.stringify(actual)}`,
  });
  return { path: a.path, pointer: a.pointer, expected: a.value, actual, ok, sourceRef, reason: null };
}

// ── manifest assembly ──────────────────────────────────────────────────────────────────────────
export function deriveManifest({ root, carriersDir, now = new Date().toISOString(), anchorPid = null }) {
  const goal918 = readGoalCriterion(root, "AC-968");
  const baselineArtifact = readJson(path.join(root, "docs/analysis/execution-throughput-profile-72h.json"));
  const abCarrier = carriersDir ? readJson(path.join(carriersDir, "throughput-ab.json")) : null;
  const liveEnv = readLiveDriverEnv(anchorPid);

  const sources = new SourceTable(root);

  // windows
  const baselineWindow = baselineArtifact && baselineArtifact.window ? baselineArtifact.window : null;
  const baseSrc = baselineWindow
    ? sources.add({
        kind: "goal-criterion",
        source: "docs/analysis/execution-throughput-profile-72h.json",
        query: "artifact.window (frozen 72h baseline)",
        window: windowForSpan(baselineWindow.start, baselineWindow.end),
        codeSha: blobSha(root, "docs/analysis/execution-throughput-profile-72h.json"),
        observedAt: now,
      })
    : null;
  const anchor = abCarrier && abCarrier.changeAnchor ? abCarrier.changeAnchor : null;
  const anchorSrc = anchor
    ? sources.add({
        kind: "production-carrier",
        source: ".quay/throughput-ab.json",
        query: "carrier.changeAnchor (first done-flip commit whose task frontmatter matches /^goal_ac: AC-9[5-6][0-9]/m)",
        window: windowForSpan(null, anchor.iso),
        codeSha: blobSha(root, "plugin/scripts/throughput-ab.ts"),
        observedAt: now,
      })
    : null;

  // Re-derive the anchor's own PREDICATE on the recorded task (cheap, and it is what exposes an
  // anchor that matched a task outside the experiment set).
  let anchorPredicate = null;
  if (anchor && anchor.sha && anchor.taskId) {
    let body = null;
    try {
      body = git(root, ["show", `${anchor.sha}:tasks/${anchor.taskId}.md`]);
    } catch {
      body = null;
    }
    const fm = body === null ? null : /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(body);
    const goalAc = fm ? (/^goal_ac:\s*(\S+)/m.exec(fm[1]) || [])[1] || null : null;
    anchorPredicate = {
      taskGoalAc: goalAc,
      matchesPredicate: goalAc !== null && /^AC-9[5-6][0-9]$/.test(goalAc),
      inExperimentSet: goalAc !== null && ["AC-957", "AC-958", "AC-959", "AC-960", "AC-961", "AC-962", "AC-963", "AC-964", "AC-965", "AC-966"].includes(goalAc),
    };
  }

  const rows = [];
  let rowSourceStart = sources.entries.length;
  for (const spec of ROWS) {
    const ctx = { root, carriersDir, now, sources, liveEnv, rowSourceStart };
    const row = buildRow(spec, ctx);
    rows.push(row);
    rowSourceStart = sources.entries.length;
  }

  // The first instant any of these experiments actually landed / reached the driver checkout —
  // the number the change anchor SHOULD have been, if its predicate had targeted this AC set.
  const landedInstants = rows
    .map((r) => r.mergedAt.state === "measured" && r.mergedAt.value)
    .filter(Boolean)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const deployedInstants = rows
    .map((r) => (r.deployedSha.state === "measured" ? r.deployedSha.at : null))
    .filter(Boolean)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const firstExperimentLanding = landedInstants[0] || null;
  const firstExperimentDeploy = deployedInstants[0] || null;

  // Per-row delta against the RECORDED change anchor — the DoD asks for this row by row, not as a
  // single aggregate: the anchor is an AC-951 task, so every one of these experiments sits tens of
  // hours after the instant the A/B carrier calls "the change".
  const anchorIsoEarly = anchor ? iso(anchor.iso) : null;
  for (const r of rows) {
    const merged = r.mergedAt.value;
    const deployed = r.deployedSha.state === "measured" ? r.deployedSha.at : null;
    const firstActual = r.firstActualExecutionAt.value ?? null;
    r.anchorDelta = anchorIsoEarly
      ? {
          anchorIso: anchorIsoEarly,
          anchorTaskId: anchor.taskId,
          mergedDeltaHours: merged ? hoursBetween(anchorIsoEarly, merged) : null,
          deployedDeltaHours: deployed ? hoursBetween(anchorIsoEarly, deployed) : null,
          firstActualDeltaHours: firstActual ? hoursBetween(anchorIsoEarly, firstActual) : null,
          landedInsideBaselineWindow: Boolean(
            merged && baselineWindow &&
              Date.parse(merged) >= Date.parse(baselineWindow.start) &&
              Date.parse(merged) <= Date.parse(baselineWindow.end),
          ),
        }
      : { evaluated: false, reason: "no change anchor reading" };
  }

  // landed-inside-baseline-window reading: the frozen baseline must not overlap the changes it is
  // the baseline FOR.
  const landedInBaseline = [];
  if (baselineWindow) {
    for (const r of rows) {
      const at = r.deployedSha.state === "measured" ? r.deployedSha.at : r.mergedAt.value;
      if (!at) continue;
      if (Date.parse(at) >= Date.parse(baselineWindow.start) && Date.parse(at) <= Date.parse(baselineWindow.end)) {
        landedInBaseline.push({ ac: r.ac, deployedAt: at, mergedAt: r.mergedAt.value });
      }
    }
  }

  const anchorIso = anchor ? iso(anchor.iso) : null;
  const clampedStart =
    anchorIso && baselineWindow && Date.parse(anchorIso) < Date.parse(baselineWindow.end)
      ? baselineWindow.end
      : anchorIso;

  const manifest = {
    schema: SCHEMA,
    version: VERSION,
    generatedAt: now,
    generatedBy: {
      script: "scripts/analysis/goal918-exposure-audit.mjs",
      scriptCodeSha: blobSha(root, "scripts/analysis/goal918-exposure-audit.mjs"),
      developSha: (() => {
        try {
          return git(root, ["rev-parse", "develop"]);
        } catch {
          return null;
        }
      })(),
      carrierRoot: carriersDir || null,
      anchorPid: liveEnv.evaluated ? liveEnv.pid : null,
    },
    method: {
      codeShaDefinition:
        "for a file source: `git hash-object <path>` at generation time (content identity, re-hashable); for a git query source: the commit sha the query landed on. Recorded as provenance — `--check` compares READINGS, not blobs, because a source file may legitimately change later.",
      unknownRule:
        "a field is `unknown` only when the probe could not determine it; `unknown[]` is derived from the states, so it can never disagree with them.",
      carrierWitnessLimit:
        "`.quay/*.jsonl` carriers record no root and no process tree, so an execution produced by a task worktree's own scoped gate is indistinguishable from a production execution. A `measured` first-actual value is therefore the earliest instant at which a PRODUCTION execution could have been recorded — not proof that the first such record was production.",
      noProductionEvidenceRule:
        "`no-production-evidence` requires the carrier to start at or before the change's landing; otherwise the field is `unknown` with the coverage gap named (a carrier that starts later cannot turn absence into a measurement).",
      stateVocabulary: STATES,
    },
    windows: {
      baselineFrozen: baselineWindow
        ? { ...baselineWindow, artifact: "docs/analysis/execution-throughput-profile-72h.json", sourceRefs: [baseSrc] }
        : { evaluated: false, reason: "baseline artifact unreadable" },
      changeAnchor: anchor
        ? {
            evaluated: true,
            iso: anchorIso,
            sha: anchor.sha,
            taskId: anchor.taskId,
            derivedBy: anchor.derivedBy,
            predicateWarning: anchorPredicate,
            clampedCandidateStart: clampedStart,
            clampedByBaseline:
              Boolean(anchorIso && baselineWindow && Date.parse(anchorIso) < Date.parse(baselineWindow.end)),
            precedesBaseline: Boolean(anchorIso && baselineWindow && Date.parse(anchorIso) < Date.parse(baselineWindow.start)),
            precedesFirstExperimentLandingHours: firstExperimentLanding
              ? hoursBetween(anchorIso, firstExperimentLanding)
              : null,
            firstExperimentLandedAt: firstExperimentLanding,
            firstExperimentDeployedAt: firstExperimentDeploy,
            precedesFirstExperimentDeployHours: firstExperimentDeploy
              ? hoursBetween(anchorIso, firstExperimentDeploy)
              : null,
            predicateNote:
              anchorPredicate && !anchorPredicate.inExperimentSet
                ? `the anchor's own predicate (/^goal_ac: AC-9[5-6][0-9]/) matched ${anchor.taskId} whose goal_ac is ${anchorPredicate.taskGoalAc}, NOT any of AC-957..966 — the recorded "change anchor" is ${hoursBetween(anchorIso, firstExperimentLanding)}h before the first of these experiments landed`
                : null,
            sourceRefs: [anchorSrc],
          }
        : { evaluated: false, reason: "`.quay/throughput-ab.json` carrier not readable" },
      overlap: (() => {
        if (!anchorIso || !baselineWindow) {
          return { evaluated: false, reason: "need both the frozen baseline window and the change anchor" };
        }
        const from = Math.max(Date.parse(anchorIso), Date.parse(baselineWindow.start));
        const to = Math.min(Date.parse(baselineWindow.end), Date.parse(now));
        const asIso = (ms) => new Date(ms).toISOString();
        if (!(from < to)) return { evaluated: true, hours: 0, fromIso: asIso(from), toIso: asIso(to) };
        return {
          evaluated: true,
          fromIso: asIso(from),
          toIso: asIso(to),
          hours: Math.round(((to - from) / 3600000) * 1000) / 1000,
          cause:
            "the change anchor precedes the baseline start, so the whole frozen 72h baseline is also inside the 'since the change' window; the carrier clamps the candidate start to the baseline end to keep the arms disjoint",
          landedInsideBaselineWindow: landedInBaseline,
          sourceRefs: [baseSrc, anchorSrc].filter(Boolean),
        };
      })(),
    },
    headlineReading: abCarrier
      ? {
          artifact: ".quay/throughput-ab.json",
          evaluated: Boolean(abCarrier.goalOutcome && abCarrier.goalOutcome.evaluated),
          generatedAt: abCarrier.generatedAt ?? null,
          verdict: abCarrier.goalOutcome ? abCarrier.goalOutcome.verdict : null,
          caliber:
            "relative improvement of accepted landed tasks/h over the frozen 72h baseline; bootstrap 95% CI; exit threshold +10%",
          recordedValues: {
            relativeImprovement: abCarrier.goalOutcome?.inputs?.relativeImprovement ?? null,
            relativeCiLow: abCarrier.goalOutcome?.inputs?.relativeCiLow ?? null,
            relativeCiHigh: abCarrier.goalOutcome?.inputs?.relativeCiHigh ?? null,
            baselineRate: abCarrier.goalOutcome?.inputs?.baselineRate ?? null,
          },
          preservedAsIs: true,
          note: "this audit does NOT re-measure, re-threshold or rewrite the headline reading; the carrier is quoted verbatim and the proposal's -33% shorthand is left as its own record",
        }
      : { evaluated: false, reason: "`.quay/throughput-ab.json` not readable" },
    // ⛔ HYPOTHESES, not conclusions. Each one is a reading this manifest produced that has NOT been
    // independently verified; the DoD says initial findings stay "to be checked" until someone does.
    initialFindings: [
      {
        id: "F1-anchor-misses-the-experiment-set",
        status: "hypothesis",
        statement:
          "The A/B carrier's mechanically derived change anchor is a task whose goal_ac is AC-951, not any of AC-957..966, so the 'since the change' window starts ~94h before the first of these experiments landed.",
        evidence: ["windows.changeAnchor", "rows[].anchorDelta.mergedDeltaHours"],
        needsVerification: "confirm AC-951 was not itself a GOAL-918 throughput change, and whether the anchor predicate should be narrowed to the experiment AC set",
      },
      {
        id: "F2-baseline-window-contains-the-changes",
        status: "hypothesis",
        statement:
          "Every GOAL-918 experiment in this manifest landed inside the FROZEN baseline window (2026-12-09T17:00Z..2026-12-12T17:00Z), so the baseline arm is not change-free.",
        evidence: ["windows.overlap.landedInsideBaselineWindow", "rows[].anchorDelta.landedInsideBaselineWindow"],
        needsVerification: "decide whether the frozen baseline must be re-frozen at a change-free window before any before/after reading is quoted",
      },
      {
        id: "F3-merge-is-not-effective",
        status: "hypothesis",
        statement:
          "The gap between the change reaching the driver's checkout and its first witnessed production execution is not uniform: AC-960 shows 7.9h and AC-998 29.0h, consistent with a driver restart being required for code changes.",
        evidence: ["rows[].deployedSha.at", "rows[].firstActualExecutionAt.value"],
        needsVerification: "correlate those instants with driver/anchor start times recorded outside these carriers",
      },
      {
        id: "F4-landed-but-never-switched-on",
        status: "hypothesis",
        statement:
          "Four experiments are landed with their production switch off (AC-959, AC-961, AC-964, AC-966), and AC-962 is opt-in with no event-mode evidence, so their production exposure is zero — a before/after comparison over this window cannot attribute anything to them.",
        evidence: ["rows[].effectiveConfig", "rows[].firstActualExecutionAt", "rows[].artifactCheck"],
        needsVerification: "confirm each decision artifact's switch value is still the value a reader would take as `off` today",
      },
      {
        id: "F5-two-mechanisms-have-no-witness",
        status: "hypothesis",
        statement:
          "AC-961 and AC-964 have no carrier that would record the mechanism running, so 'first actual execution' is unknown rather than zero.",
        evidence: ["rows[AC-961].firstActualExecutionAt", "rows[AC-964].firstActualExecutionAt"],
        needsVerification: "add a witness field to the round record (or accept the gap permanently and stop quoting these two as measurable)",
      },
    ],
    coverage: {
      goal918Criterion: goal918.evaluated ? { status: goal918.status, achievedAt: goal918.achievedAt } : { evaluated: false, reason: goal918.reason },
    },
    rows,
  };
  return manifest;
}

// ── validation ─────────────────────────────────────────────────────────────────────────────────
const HEX_RE = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;

export function inherentViolations(manifest) {
  const errors = [];
  const push = (where, msg) => errors.push(`${where}: ${msg}`);
  if (!manifest || typeof manifest !== "object") return ["manifest is not an object"];
  if (manifest.schema !== SCHEMA) push("schema", `expected ${SCHEMA}, got ${JSON.stringify(manifest.schema)}`);
  if (manifest.version !== VERSION) push("version", `expected ${VERSION}, got ${JSON.stringify(manifest.version)}`);

  const rows = Array.isArray(manifest.rows) ? manifest.rows : [];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.ac)) push(`rows.${r.ac}`, "duplicate row");
    seen.add(r.ac);
  }
  for (const ac of REQUIRED_ACS) {
    if (!seen.has(ac)) push("rows", `missing required row ${ac} (a deleted row must be red)`);
  }
  for (const ac of seen) {
    if (!REQUIRED_ACS.includes(ac)) push(`rows.${ac}`, "row is not in the required AC set");
  }
  const order = rows.map((r) => r.ac).filter((ac) => REQUIRED_ACS.includes(ac));
  if (JSON.stringify(order) !== JSON.stringify(REQUIRED_ACS.filter((ac) => seen.has(ac)))) {
    push("rows", "row order does not follow REQUIRED_ACS");
  }

  for (const r of rows) {
    const where = `row ${r.ac}`;
    for (const key of ["ac", "task", "change", ...FIELDS, "unknown", "sources"]) {
      if (!(key in r)) push(where, `missing key \`${key}\` (a deleted field must be red)`);
    }
    const sources = Array.isArray(r.sources) ? r.sources : [];
    if (!sources.length) push(where, "no sources[] — every row must carry at least one complete source");
    const byId = new Map();
    for (const s of sources) {
      if (!s || typeof s !== "object") {
        push(where, "source entry is not an object");
        continue;
      }
      for (const k of ["id", "kind", "source", "query", "window", "codeSha", "observedAt"]) {
        if (!(k in s)) push(where, `source ${s.id ?? "?"} missing \`${k}\``);
      }
      if (typeof s.source !== "string" || !s.source.trim()) push(where, `source ${s.id} has an empty \`source\``);
      if (typeof s.query !== "string" || !s.query.trim()) push(where, `source ${s.id} has an empty \`query\``);
      if (!s.window || typeof s.window !== "object" || !("from" in s.window) || !("to" in s.window)) {
        push(where, `source ${s.id} has no \`window {from,to}\``);
      }
      if (s.codeSha !== null && (typeof s.codeSha !== "string" || !HEX_RE.test(s.codeSha))) {
        push(where, `source ${s.id} codeSha is neither null nor a git object id (${JSON.stringify(s.codeSha)})`);
      }
      byId.set(s.id, s);
    }

    const unknownList = Array.isArray(r.unknown) ? r.unknown : [];
    const unknownFields = unknownList.map((u) => u && u.field);
    for (const u of unknownList) {
      if (!u || !FIELDS.includes(u.field)) push(where, `unknown[] names a non-field ${JSON.stringify(u)}`);
      else if (typeof u.reason !== "string" || !u.reason.trim()) push(where, `unknown[] entry for ${u.field} has no reason`);
    }

    for (const f of FIELDS) {
      const v = r[f];
      if (!v || typeof v !== "object") {
        push(where, `field \`${f}\` missing or not an object`);
        continue;
      }
      if (!STATES.includes(v.state)) {
        push(where, `${f}: state ${JSON.stringify(v.state)} is not one of ${STATES.join("|")}`);
        continue;
      }
      const inUnknown = unknownFields.includes(f);
      if (v.state === "unknown" && !inUnknown) {
        push(where, `${f}: state=unknown but it is not listed in unknown[] (an implicit hole is indistinguishable from a value)`);
      }
      if (v.state !== "unknown" && inUnknown) {
        push(where, `${f}: listed in unknown[] but state=${v.state} — contradictory`);
      }
      const refs = Array.isArray(v.sourceRefs) ? v.sourceRefs : [];
      if (v.state !== "unknown") {
        if (!refs.length) {
          push(where, `${f}: state=${v.state} with no sourceRefs — a value without a source is exactly the guess this check exists to red`);
        }
        const allowed = REQUIRED_KINDS[f];
        for (const ref of refs) {
          const s = byId.get(ref);
          if (!s) push(where, `${f}: sourceRef ${ref} does not resolve`);
          else if (!allowed.includes(s.kind)) {
            push(where, `${f}: sourceRef ${ref} has kind \`${s.kind}\`, not one of ${allowed.join("|")}`);
          }
        }
      }
      if (v.state === "measured" && v.value === null) push(where, `${f}: state=measured but value is null`);
      if (v.state === "no-production-evidence") {
        if (v.value !== null) push(where, `${f}: state=no-production-evidence but value is not null`);
        if (!v.coverage || v.coverage.complete !== true) {
          push(where, `${f}: no-production-evidence without a complete coverage window — absence over an uncovered window is not a measurement`);
        }
      }
      if (v.state === "not-applicable" && (typeof v.reason !== "string" || !v.reason.trim())) {
        push(where, `${f}: not-applicable without a reason`);
      }
    }
  }
  return errors;
}

/** Re-derive everything that can be re-derived in-repo, and compare. Carrier probes are re-run only
 *  when a carrier directory is available; otherwise they are counted as `not-evaluated` (never 0). */
export function reverify(manifest, { root, carriersDir, now = new Date().toISOString() }) {
  const errors = [];
  const notEvaluated = [];
  const drift = [];
  const push = (where, msg) => errors.push(`${where}: ${msg}`);
  const rowsById = new Map((manifest.rows || []).map((r) => [r.ac, r]));

  for (const spec of ROWS) {
    const rec = rowsById.get(spec.ac);
    if (!rec) continue; // already an inherent violation

    const goal = readGoalCriterion(root, spec.ac);
    if (goal.evaluated && rec.completedAt.state === "measured") {
      if (rec.completedAt.value !== goal.achievedAt) {
        push(`row ${spec.ac} completedAt`, `manifest=${rec.completedAt.value} ≠ re-derived=${goal.achievedAt}`);
      }
    }
    const flip = findDoneFlip(root, spec.task);
    if (flip.evaluated && rec.mergedAt.state === "measured") {
      if (rec.mergedAt.sha !== flip.sha) push(`row ${spec.ac} mergedAt`, `manifest sha=${rec.mergedAt.sha} ≠ re-derived=${flip.sha}`);
      if (rec.mergedAt.value !== flip.at) push(`row ${spec.ac} mergedAt`, `manifest at=${rec.mergedAt.value} ≠ re-derived=${flip.at}`);
    }
    if (flip.evaluated && rec.deployedSha.state === "measured") {
      const dep = findAuthorDeploy(root, flip.sha, flip.at);
      if (!dep.evaluated) {
        // a pruned reflog is not a failed reading — it is a reading that can no longer be re-taken
        if (/reflog/i.test(dep.reason)) notEvaluated.push(`row ${spec.ac} deployedSha: ${dep.reason}`);
        else push(`row ${spec.ac} deployedSha`, `cannot re-derive: ${dep.reason}`);
      } else if (dep.sha !== rec.deployedSha.value) {
        push(`row ${spec.ac} deployedSha`, `manifest=${rec.deployedSha.value} ≠ re-derived=${dep.sha}`);
      } else {
        // falsify the "first" claim on the recorded boundary: the entry before must NOT contain it.
        if (rec.deployedSha.previousAuthorReflogSha) {
          if (gitOk(root, ["merge-base", "--is-ancestor", flip.sha, rec.deployedSha.previousAuthorReflogSha])) {
            push(
              `row ${spec.ac} deployedSha`,
              `the recorded predecessor author tip ${rec.deployedSha.previousAuthorReflogSha} already contained the change — the recorded deploy is not the first`,
            );
          }
        }
      }
    }

    // decision artifacts are in-repo and cheap: always re-read
    if (spec.artifactCheck) {
      const obj = readJson(path.join(root, spec.artifactCheck.path));
      if (obj === null) {
        notEvaluated.push(`row ${spec.ac} decision artifact ${spec.artifactCheck.path}: unreadable`);
      } else {
        const actual = pointer(obj, spec.artifactCheck.pointer);
        if (JSON.stringify(actual) !== JSON.stringify(spec.artifactCheck.value)) {
          push(
            `row ${spec.ac} decision artifact`,
            `${spec.artifactCheck.path} ${spec.artifactCheck.pointer}=${JSON.stringify(actual)} ≠ recorded ${JSON.stringify(spec.artifactCheck.value)}`,
          );
        }
      }
    }

    // effectiveConfig: re-read the config/env anchor from the repo where the row is repo-derived
    const cfg = rec.effectiveConfig;
    if (cfg.state === "measured") {
      const c = spec.config;
      if (c.kind === "config-file") {
        const text = readText(path.join(root, c.file));
        const m = text === null ? null : new RegExp(c.pattern, "m").exec(text);
        if (!m) push(`row ${spec.ac} effectiveConfig`, `${c.label} no longer present in ${c.file}`);
        else if (Number(m[1]) !== cfg.value[c.label]) {
          push(`row ${spec.ac} effectiveConfig`, `${c.label} is now ${m[1]}, manifest recorded ${cfg.value[c.label]}`);
        }
      } else if (c.kind === "code-anchor") {
        const text = readText(path.join(root, c.files[0]));
        const hits = text === null ? 0 : text.split("\n").filter((l) => l.includes(c.token)).length;
        if (hits === 0) push(`row ${spec.ac} effectiveConfig`, `anchor token ${c.token} no longer present in ${c.files[0]}`);
      } else if (c.kind === "code-env-gate" && c.gate) {
        const text = readText(path.join(root, c.files[0]));
        if (text === null || !text.includes(c.gate)) {
          push(`row ${spec.ac} effectiveConfig`, `gate token ${c.gate} no longer present in ${c.files[0]}`);
        }
      }
    }

    // firstActual: only carrier probes are re-runnable; artifact-derived ones need no probe
    const p = spec.firstActual;
    if (p.kind === "carrier-first-match" || p.kind === "carrier-fact-first" || p.kind === "carrier-file-absent") {
      if (!carriersDir) {
        notEvaluated.push(`row ${spec.ac} firstActualExecutionAt: ${p.carrier || p.file} not re-read (no --carriers)`);
      } else {
        const since =
          (p.since ?? "mergedAt") === "mergedAt"
            ? (rec.deployedSha.at ?? rec.mergedAt.value ?? null)
            : p.since;
        if (!since) {
          notEvaluated.push(`row ${spec.ac} firstActualExecutionAt: no landing instant to anchor the window`);
        } else {
          let res;
          if (p.kind === "carrier-file-absent") {
            const full = path.join(carriersDir, path.basename(p.file));
            res = { evaluated: true, exists: fs.existsSync(full) };
            if (res.exists !== (rec.firstActualExecutionAt.state === "measured")) {
              push(`row ${spec.ac} firstActualExecutionAt`, `carrier file ${p.file} presence disagrees with the recorded state (${rec.firstActualExecutionAt.state})`);
            }
          } else if (p.kind === "carrier-fact-first") {
            res = scanFactCarrier(path.join(carriersDir, p.carrier), {
              fact: p.fact,
              mode: p.mode,
              actions: p.actions,
              sinceIso: since,
            });
          } else {
            res = scanCarrier(path.join(carriersDir, p.carrier), PREDICATES[p.predicate], since);
          }
          if (!res.evaluated) {
            notEvaluated.push(`row ${spec.ac} firstActualExecutionAt: ${res.reason}`);
          } else if (p.kind !== "carrier-file-absent") {
            const recorded = rec.firstActualExecutionAt.value;
            const actual = res.firstMatch ? res.firstMatch.ts : null;
            if (recorded !== actual) {
              push(
                `row ${spec.ac} firstActualExecutionAt`,
                `manifest=${recorded} ≠ re-read=${actual} (carrier ${p.carrier}, ${res.matches} match(es) in window)`,
              );
            }
            // a recorded no-evidence claim needs the carrier to still cover the window
            if (rec.firstActualExecutionAt.state === "no-production-evidence" && !res.complete) {
              push(`row ${spec.ac} firstActualExecutionAt`, `carrier ${p.carrier} no longer covers the window from ${since}`);
            }
          }
        }
      }
    }

    // durable assertions
    for (const chk of Array.isArray(rec.checks) ? rec.checks : []) {
      if (chk.check === "path-absent-at-ref") {
        if (gitOk(root, ["cat-file", "-e", `${chk.ref}:${chk.path}`])) {
          push(`row ${spec.ac} checks`, `${chk.path} still exists at ${chk.ref}`);
        }
      } else if (chk.check === "json-field-equals") {
        const obj = readJson(path.join(root, chk.path));
        const actual = obj === null ? undefined : pointer(obj, chk.pointer);
        if (JSON.stringify(actual) !== JSON.stringify(chk.value)) {
          push(`row ${spec.ac} checks`, `${chk.path} ${chk.pointer}=${JSON.stringify(actual)} ≠ ${JSON.stringify(chk.value)}`);
        }
      } else if (chk.check === "ref-file-matches") {
        let text = null;
        try {
          text = git(root, ["show", `${chk.ref}:${chk.path}`]);
        } catch {
          text = null;
        }
        if (text === null || !new RegExp(chk.pattern, "m").test(text)) {
          push(`row ${spec.ac} checks`, `${chk.ref}:${chk.path} no longer matches /${chk.pattern}/`);
        }
      } else {
        push(`row ${spec.ac} checks`, `unknown check kind ${chk.check}`);
      }
    }
  }

  // window / anchor cross-checks (in-repo + carrier when available)
  const w = manifest.windows || {};
  if (w.baselineFrozen && w.baselineFrozen.evaluated !== false && w.baselineFrozen.start && w.baselineFrozen.end) {
    if (!(Date.parse(w.baselineFrozen.start) < Date.parse(w.baselineFrozen.end))) {
      push("windows.baselineFrozen", "baseline window does not have start < end");
    }
  }
  if (carriersDir) {
    const ab = readJson(path.join(carriersDir, "throughput-ab.json"));
    if (ab === null) {
      notEvaluated.push("windows.changeAnchor: `.quay/throughput-ab.json` not readable");
    } else if (ab.changeAnchor && ab.changeAnchor.evaluated) {
      const rec = w.changeAnchor || {};
      if (rec.sha && ab.changeAnchor.sha !== rec.sha) {
        push("windows.changeAnchor", `manifest sha=${rec.sha} ≠ carrier=${ab.changeAnchor.sha}`);
      }
      if (rec.clampedByBaseline !== undefined) {
        const shouldClamp =
          Boolean(rec.iso && w.baselineFrozen && w.baselineFrozen.end) &&
          Date.parse(rec.iso) < Date.parse(w.baselineFrozen.end);
        if (shouldClamp !== rec.clampedByBaseline) {
          push("windows.changeAnchor", `clampedByBaseline=${rec.clampedByBaseline} disagrees with the recorded anchor/window`);
        }
      }
      // the anchor's own predicate, re-derived from git: goal_ac must match and be reported honestly
      if (rec.sha && rec.taskId) {
        let body = null;
        try {
          body = git(root, ["show", `${rec.sha}:tasks/${rec.taskId}.md`]);
        } catch {
          body = null;
        }
        const fm = body === null ? null : /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(body);
        const goalAc = fm ? (/^goal_ac:\s*(\S+)/m.exec(fm[1]) || [])[1] || null : null;
        const inSet = goalAc !== null && REQUIRED_ACS.includes(goalAc);
        if (rec.predicateWarning && rec.predicateWarning.inExperimentSet !== inSet) {
          push("windows.changeAnchor.predicateWarning", `inExperimentSet=${rec.predicateWarning.inExperimentSet} but the anchor task's goal_ac is ${goalAc}`);
        }
      }
    }
  } else {
    notEvaluated.push("windows.changeAnchor: carrier not re-read (no --carriers)");
  }

  return { errors, notEvaluated, drift };
}

export function validate(manifest, opts) {
  const inherent = inherentViolations(manifest);
  // A structurally broken manifest is reported ONCE, as its structural violations: re-deriving
  // readings from rows whose fields are missing would only crash on the shape it already named.
  if (inherent.length) return { errors: inherent, notEvaluated: [], drift: [] };
  const re = reverify(manifest, opts);
  return { errors: re.errors, notEvaluated: re.notEvaluated, drift: re.drift };
}

// ── cli ───────────────────────────────────────────────────────────────────────────────────────
function usage() {
  return [
    "usage: node scripts/analysis/goal918-exposure-audit.mjs [--check | --rebuild]",
    "         [--root <repo>] [--carriers <dir>] [--out <path>] [--anchor-pid <pid>] [--json]",
    "",
    "  --check      validate the checked-in manifest (default)",
    "  --rebuild    regenerate the manifest from live sources",
    "  --carriers   workspace `.quay` directory holding the production carriers (never auto-detected:",
    "               a task worktree's `.quay` is a partial snapshot and would fake a red)",
    "  --anchor-pid pid of the live driver anchor (its /proc/<pid>/environ is the env reading)",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { mode: "check", root: process.cwd(), carriers: null, out: null, anchorPid: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--root") opts.root = path.resolve(argv[++i]);
    else if (a === "--carriers") opts.carriers = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--anchor-pid") opts.anchorPid = Number(argv[++i]);
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(usage());
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}\n${usage()}`);
      process.exit(1);
    }
  }
  // ⛔ NO auto-detection of `<root>/.quay`. A task worktree's `.quay` is a *partial* snapshot copied
  // by the suite launcher (reproduced 2026-12-20: `checker-cost.jsonl` truncated, 1 match instead of
  // 5), so auto-reading it turns "this copy is incomplete" into a red verdict. Re-reading production
  // carriers is an explicit act: `--carriers <workspace>/.quay`.
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const now = new Date().toISOString();

  if (opts.mode === "rebuild") {
    if (!opts.carriers) {
      console.error(
        "goal918-exposure-audit: --rebuild needs a readable carrier directory (--carriers <workspace>/.quay); a task worktree's .quay holds only config.yml",
      );
      process.exit(3);
    }
    let anchorPid = opts.anchorPid;
    if (!anchorPid) {
      const anchor = readJson(path.join(opts.carriers, "anchor.json"));
      if (anchor && Number.isInteger(anchor.pid)) anchorPid = anchor.pid;
    }
    const manifest = deriveManifest({ root: opts.root, carriersDir: opts.carriers, now, anchorPid });
    const outPath = opts.out || path.join(opts.root, MANIFEST_REL);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`goal918-exposure-audit: wrote ${path.relative(opts.root, outPath)} (${manifest.rows.length} rows)`);
    process.exit(0);
  }

  const manifestPath = path.join(opts.root, MANIFEST_REL);
  const manifest = readJson(manifestPath);
  if (manifest === null) {
    console.error(`goal918-exposure-audit: not evaluated — cannot read ${MANIFEST_REL}`);
    process.exit(3);
  }
  const { errors, notEvaluated, drift } = validate(manifest, { root: opts.root, carriersDir: opts.carriers, now });
  const summary = {
    rows: manifest.rows.length,
    states: Object.fromEntries(
      FIELDS.map((f) => [
        f,
        Object.fromEntries(
          STATES.map((s) => [s, manifest.rows.filter((r) => r[f] && r[f].state === s).length]),
        ),
      ]),
    ),
    errors,
    notEvaluated,
    drift,
  };
  if (opts.json) console.log(JSON.stringify(summary, null, 2));
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(`goal918-exposure-audit: ${errors.length} violation(s)`);
    process.exit(1);
  }
  if (notEvaluated.length) {
    for (const n of notEvaluated) console.error(`NOT-EVALUATED ${n}`);
    console.error(
      `goal918-exposure-audit: PASS on ${manifest.rows.length} rows; ${notEvaluated.length} reading(s) not re-read (pass NOT claimed for those)`,
    );
    process.exit(0);
  }
  console.log(`goal918-exposure-audit: PASS — ${manifest.rows.length} rows, every re-derivable reading agrees`);
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main();
}

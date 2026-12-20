// claim-task.ts — the two-machine git-branch claiming protocol's PURE decision half
// (gap-two-machine-collaboration-git-branch-claiming, AC1/AC2/AC4).
//
// Two machines (A and B) execute tasks against a shared bare repo. The claim marker is a branch
// named `task/<id>` on the SHARED BARE REPO — the only truly cross-host state store: telemetry
// inProgress files and worktree directories are LOCAL to one machine (B cannot see A's), whereas
// `git ls-remote` on the shared repo shows both machines' `task/*` branches. Claiming = pushing an
// empty marker commit to `refs/heads/task/<id>`; the branch's EXISTENCE on the shared repo is the
// distributed mutual exclusion. This module is the DECISION half (pure, unit-tested); the git
// push/delete side effects live in claim-task.sh / release-task.sh.
//
// Three verdicts:
//   claimable        — `task/<id>` is not in-flight AND the candidate's `## Touches` are disjoint
//                      from every in-flight peer's (AC2).
//   already-claimed  — `task/<id>` is already in-flight on the shared repo (either machine owns it).
//   touches-overlap  — the candidate's `## Touches` overlap an in-flight peer. AC2: reuse the
//                      single-source checkTouchesPair — the SAME constraint that serializes same-host
//                      overlapping tasks; the cross-host claim just enforces it EARLIER (at claim
//                      time), so two machines never start touching work that will collide at fan-in.
//
// The disjointness verdict is IMPORTED from touches-orthogonality-check.ts (ADR-004 single-source —
// NEVER a second copy). The expander is `expandDeclaredTouches` (the same declared-path expander the
// dispatch gate uses: a task creating NEW files is judged on declared intent, not the current
// filesystem). Peer task bodies are read from the LOCAL `tasks/<peer>.md` by id — both machines share
// the task board, so the declared `## Touches` are the same on either host.
//
// CLI (also invoked by claim-task.sh):
//   node --experimental-strip-types claim-task.ts --task tasks/<id>.md --root <repo>
//        [--in-flight <id1,id2,...>] [--json]
//   --in-flight: explicit peer task ids (the AC2 test seam; the bash wrapper passes the ids derived
//                from `git ls-remote --heads <remote> 'refs/heads/task/*'`).
//   stdout: `claimable` | `already-claimed` | `touches-overlap` (+ reason). Exit 0 iff claimable.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { isDirectEntry, flagValue } from "./gate-script-base.ts";
import { parseTouches, checkTouchesPair } from "./touches-orthogonality-check.ts";
import { expandDeclaredTouches } from "./concurrent-batch-scheduler.ts";

/** Parse `git ls-remote --heads <remote>` output lines into {sha, ref} entries. */
export function parseLsRemoteHeads(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const m = /^([0-9a-f]{40})\t(refs\/heads\/.+)$/.exec(line.trim());
    if (m) out.push({ sha: m[1], ref: m[2] });
  }
  return out;
}

/** Derive the in-flight task ids from `refs/heads/task/<id>` refs (deduplicated, sorted). */
export function deriveInFlightTaskIds(refs) {
  const ids = [];
  const seen = new Set();
  for (const r of refs) {
    const m = /^refs\/heads\/task\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(r.ref);
    if (m && !seen.has(m[1])) {
      seen.add(m[1]);
      ids.push(m[1]);
    }
  }
  return ids.sort();
}

/**
 * Decide whether the candidate task may be claimed, given the in-flight task set (derived from the
 * shared repo's `task/*` branches).
 *
 * @param {{hasSection: boolean, globs: string[]}} candidate — parseTouches(candidateBody)
 * @param {string} candidateId — the candidate's task id (basename of its tasks/<id>.md)
 * @param {Array<{id: string, parsed: {hasSection: boolean, globs: string[]}}>} peers — every
 *        in-flight peer task (parseTouches of each tasks/<peer>.md)
 * @param {(globs: string[]) => Set<string>} expand — declared-path expander (injected for
 *        testability; production passes `(globs) => expandDeclaredTouches(globs, root)`)
 * @returns {{claimable: boolean, code: "claimable"|"already-claimed"|"touches-overlap",
 *            reason: string, overlaps?: string[]}}
 */
export function decideClaim(candidate, candidateId, peers, expand) {
  if (peers.some((p) => p.id === candidateId)) {
    return {
      claimable: false,
      code: "already-claimed",
      reason: `task/${candidateId} is already in-flight on the shared repo (claim branch exists)`,
    };
  }
  for (const peer of peers) {
    const r = checkTouchesPair(candidate, peer.parsed, expand);
    if (!r.disjoint) {
      return {
        claimable: false,
        code: "touches-overlap",
        reason: `touches overlap in-flight task ${peer.id}: ${r.reason}`,
        overlaps: r.overlaps.length ? r.overlaps : undefined,
      };
    }
  }
  return { claimable: true, code: "claimable", reason: "disjoint from every in-flight task on the shared repo" };
}

// ── SHADOW EXPERIMENT: snapshot-only vs single-CAS-ledger admission ──────────────────────────────
// (gap-claim-protocol-shadow-experiment, goal criterion AC-1027.)
//
// WHY: `decideClaim` above reads the shared repo's `task/*` refs ONCE and the claim push is an
// atomic compare-and-swap PER REF — so two DISTINCT task ids never contend with each other, and two
// candidates whose `## Touches` overlap can BOTH be admitted from the same stale snapshot. That
// window is reproduced by plugin/test/claim-overlap-race.test.mjs (goal AC-1025). The CANDIDATE
// policy below instead puts the whole in-flight set behind ONE ledger ref: read the ledger, evaluate
// Touches, then compare-and-swap the ledger ref from the read revision to the revision that includes
// the candidate. A CAS miss means another writer moved the ledger, so the candidate must re-read the
// COMPLETE snapshot and re-evaluate Touches — serializable admission, paid for with a shared write
// point plus retry cost.
//
// WHAT THIS IS NOT: a concurrency proof. `shadowCompare` is a PURE comparison of the two policies
// over ONE frozen, revision-bound snapshot: it shows WHAT each policy decides and what each costs,
// not that the ledger is atomic. Atomicity is established by the isolated local races
// (plugin/test/claim-overlap-race.test.mjs, AC-1025) and by the temporary-local CAS arm in
// plugin/test/claim-protocol-shadow.test.mjs — never by this comparison.
//
// NOT WIRED INTO PRODUCTION: `main` / `decideClaim` are untouched; the production claim path still
// runs the snapshot-only policy (DoD: the experiment does not switch it), and the ledger entry
// points below are reachable only from the shadow test.

/**
 * Canonical form of a claim snapshot: entries sorted by id, each entry's Touches deduplicated and
 * sorted. Same claims ⇒ same revision, no matter how the caller ordered them. Fail-closed: a
 * malformed entry (no id, no touches[] of strings, duplicate id) throws rather than being coerced
 * into a comparable shape.
 *
 * @param {Array<{id: string, touches: string[]}>} entries
 * @returns {Array<{id: string, touches: string[]}>}
 */
export function canonicalSnapshotEntries(entries) {
  if (!Array.isArray(entries)) throw new Error("claim snapshot: entries must be an array");
  const seen = new Set();
  const out = entries.map((e, i) => {
    if (!e || typeof e !== "object") throw new Error(`claim snapshot: entry #${i} is not an object`);
    if (typeof e.id !== "string" || !e.id) throw new Error(`claim snapshot: entry #${i} has no id`);
    if (!Array.isArray(e.touches) || e.touches.some((t) => typeof t !== "string")) {
      throw new Error(`claim snapshot: entry ${e.id} has no touches[] array of strings`);
    }
    if (seen.has(e.id)) throw new Error(`claim snapshot: duplicate entry id ${e.id}`);
    seen.add(e.id);
    return { id: e.id, touches: [...new Set(e.touches)].sort() };
  });
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The revision a decision is BOUND to: sha256 over the canonical snapshot. Content-addressed, so
 * "same revision" and "same claim set" are the same statement.
 *
 * @param {Array<{id: string, touches: string[]}>} entries
 * @returns {string} `sha256:<16 hex>`
 */
export function snapshotRevision(entries) {
  const canon = canonicalSnapshotEntries(entries);
  return `sha256:${createHash("sha256").update(JSON.stringify(canon)).digest("hex").slice(0, 16)}`;
}

/**
 * Ledger serialization (the complete admitted set, one document) + its strict inverse.
 * @param {Array<{id: string, touches: string[]}>} entries
 * @returns {string}
 */
export function encodeLedger(entries) {
  return `${JSON.stringify({ entries: canonicalSnapshotEntries(entries) }, null, 2)}\n`;
}

/**
 * @param {string} text — ledger document (JSON)
 * @returns {Array<{id: string, touches: string[]}>}
 */
export function decodeLedger(text) {
  let doc;
  try {
    doc = JSON.parse(String(text));
  } catch (err) {
    throw new Error(`claim ledger: not JSON (${err.message})`);
  }
  if (!doc || !Array.isArray(doc.entries)) throw new Error("claim ledger: no entries[] array");
  return canonicalSnapshotEntries(doc.entries);
}

/** Synthesize the task-body form of a snapshot entry so the ONE touch parser parses it (no re-impl). */
function touchesBody(touches) {
  return `## Touches\n\n${touches.map((t) => `- ${t}`).join("\n")}\n`;
}

/** Peer views for `decideClaim`: each entry parsed by the single-source `parseTouches`. */
function peerViews(entries) {
  return entries.map((e) => ({ id: e.id, parsed: parseTouches(touchesBody(e.touches)) }));
}

/**
 * CURRENT policy, as one decision bound to one revision: read the snapshot ONCE, evaluate Touches
 * against exactly that snapshot, decide. This calls the production `decideClaim` — the shadow's
 * "current policy" arm IS the production decision function, not a re-implementation of it.
 *
 * @param {{candidateId: string, candidateTouches: string[],
 *          readSnapshot: () => {revision: string, entries: Array<{id: string, touches: string[]}>},
 *          expand: (globs: string[]) => Set<string>}} args
 * @returns {{policy: string, candidateId: string, claimable: boolean, accepted: boolean,
 *            verdict: string, reason: string, revision: string,
 *            cost: {snapshotReads: number, expansions: number, casAttempts: number, casMisses: number}}}
 */
export function decideSnapshotOnly({ candidateId, candidateTouches, readSnapshot, expand }) {
  const snap = readSnapshot(); // the policy's ONLY read of shared state
  const entries = canonicalSnapshotEntries(snap.entries);
  let expansions = 0;
  const counted = (globs) => {
    expansions += 1; // one declared-path expansion = one Touches-adjacency unit of work
    return expand(globs);
  };
  const d = decideClaim(parseTouches(touchesBody(candidateTouches)), candidateId, peerViews(entries), counted);
  return {
    policy: "snapshot-only",
    candidateId,
    claimable: d.claimable,
    accepted: d.claimable, // policy-neutral acceptance bit: the shadow's disagreement key
    verdict: d.code,
    reason: d.reason,
    revision: snap.revision,
    cost: { snapshotReads: 1, expansions, casAttempts: 0, casMisses: 0 },
  };
}

/**
 * CANDIDATE policy: check-plus-admission behind ONE ledger ref.
 *
 *   read ledger (complete snapshot) → evaluate Touches → CAS the ledger ref from the read revision
 *   to the revision including the candidate.
 *
 * A CAS miss is NOT a refusal: another writer moved the ledger, so the complete snapshot is re-read
 * and Touches is RE-EVALUATED against it (that re-read/re-evaluation is the candidate policy's cost).
 * Exhausting `maxAttempts` is reported as `cas-contended` — a distinct "could not evaluate" verdict,
 * never a refusal and never an admission (fail-closed).
 *
 * @param {{candidateId: string, candidateTouches: string[],
 *          readLedger: () => {revision: string, entries: Array<{id: string, touches: string[]}>},
 *          casLedger: (args: {expectedRevision: string, entries: Array<{id: string, touches: string[]}>}) => boolean,
 *          expand: (globs: string[]) => Set<string>, maxAttempts?: number}} args
 * @returns {{policy: string, candidateId: string, admitted: boolean, accepted: boolean, verdict: string,
 *            reason: string, revision: string|null,
 *            evaluations: Array<{revision: string, attempt: number, peerIds: string[],
 *            verdict: string, expansions: number}>, cost: {snapshotReads: number, expansions: number,
 *            casAttempts: number, casMisses: number}}}
 */
export function ledgerAdmissionCycle({ candidateId, candidateTouches, readLedger, casLedger, expand, maxAttempts = 4 }) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error("ledgerAdmissionCycle: maxAttempts must be an integer >= 1");
  const candidate = parseTouches(touchesBody(candidateTouches));
  const evaluations = [];
  let snapshotReads = 0;
  let expansions = 0;
  let casAttempts = 0;
  let casMisses = 0;
  let lastRevision = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const led = readLedger(); // ONE complete snapshot read per attempt
    snapshotReads += 1;
    lastRevision = led.revision;
    const entries = canonicalSnapshotEntries(led.entries);
    const before = expansions;
    const d = decideClaim(candidate, candidateId, peerViews(entries), (globs) => {
      expansions += 1;
      return expand(globs);
    });
    evaluations.push({
      revision: led.revision,
      attempt,
      peerIds: entries.map((e) => e.id),
      verdict: d.code,
      expansions: expansions - before,
    });
    if (!d.claimable) {
      return {
        policy: "cas-ledger",
        candidateId,
        admitted: false,
        accepted: false,
        verdict: d.code,
        reason: d.reason,
        revision: led.revision,
        evaluations,
        cost: { snapshotReads, expansions, casAttempts, casMisses },
      };
    }
    casAttempts += 1;
    const ok = casLedger({
      expectedRevision: led.revision,
      entries: canonicalSnapshotEntries([...entries, { id: candidateId, touches: candidateTouches }]),
    });
    if (ok) {
      return {
        policy: "cas-ledger",
        candidateId,
        admitted: true,
        accepted: true,
        verdict: "admitted",
        reason: `ledger CAS at ${led.revision} admitted ${candidateId}`,
        revision: led.revision,
        evaluations,
        cost: { snapshotReads, expansions, casAttempts, casMisses },
      };
    }
    casMisses += 1;
  }
  return {
    policy: "cas-ledger",
    candidateId,
    admitted: false,
    accepted: false,
    verdict: "cas-contended",
    reason: `ledger CAS missed ${casMisses} time(s) over ${maxAttempts} attempt(s) — admission NOT evaluated`,
    revision: lastRevision,
    evaluations,
    cost: { snapshotReads, expansions, casAttempts, casMisses },
  };
}

/**
 * The shadow comparison: both policies over ONE frozen, revision-bound snapshot.
 *
 * The snapshot-only arm decides every candidate INDEPENDENTLY against the frozen revision (exactly
 * what today's claimants do). The CAS-ledger arm admits candidates in the given order into a single
 * in-memory ledger whose revision is content-addressed (`snapshotRevision`), so a CAS compares the
 * full content revision; a rejected CAS re-reads and re-evaluates (see `ledgerAdmissionCycle`).
 *
 * Pure: no filesystem, no git, no remote. Two calls with equal inputs return deep-equal results —
 * that equality is the experiment's replay property, not an assumption.
 *
 * @param {{snapshot: Array<{id: string, touches: string[]}>,
 *          candidates: Array<{id: string, touches: string[]}>,
 *          expand: (globs: string[]) => Set<string>}} args
 * @returns {{revision: string, candidates: string[],
 *            snapshotOnly: Array<object>, casLedger: Array<object>,
 *            disagreements: Array<{candidate: string, snapshotOnly: {verdict: string, reason: string},
 *                                  casLedger: {verdict: string, reason: string}}>,
 *            cost: {snapshotOnly: object, casLedger: object},
 *            casLog: Array<{candidate: string, expectedRevision: string, ok: boolean}>}}
 */
export function shadowCompare({ snapshot, candidates, expand }) {
  const base = canonicalSnapshotEntries(snapshot);
  const revision = snapshotRevision(base);
  if (!Array.isArray(candidates)) throw new Error("shadowCompare: candidates must be an array");
  const ids = candidates.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new Error(`shadowCompare: duplicate candidate id in ${JSON.stringify(ids)}`);

  const frozen = { revision, entries: base };
  const snapshotOnly = candidates.map((c) =>
    decideSnapshotOnly({ candidateId: c.id, candidateTouches: c.touches, readSnapshot: () => frozen, expand }),
  );

  // One in-memory ledger, seeded with the SAME frozen revision; its revision is content-addressed,
  // so `casLedger` really compare-and-swaps on content (in production the ref's commit sha plays
  // this role — see the concurrent local arm in the shadow test).
  let ledger = { revision, entries: base };
  const casLog = [];
  const casLedger = ({ expectedRevision, entries }) => {
    const ok = expectedRevision === ledger.revision;
    if (ok) ledger = { revision: snapshotRevision(entries), entries };
    casLog.push({ candidate: entries[entries.length - 1].id, expectedRevision, ok });
    return ok;
  };
  const casLedgerDecisions = candidates.map((c) =>
    ledgerAdmissionCycle({ candidateId: c.id, candidateTouches: c.touches, readLedger: () => ledger, casLedger, expand }),
  );

  const disagreements = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const a = snapshotOnly[i];
    const b = casLedgerDecisions[i];
    // The two policies use different verdict words for the same outcome ("claimable" vs "admitted"),
    // so the disagreement key is the policy-neutral `accepted` bit — comparing vocabularies would
    // report every admitted candidate as a disagreement.
    if (a.accepted !== b.accepted) {
      disagreements.push({
        candidate: candidates[i].id,
        snapshotOnly: { verdict: a.verdict, reason: a.reason },
        casLedger: { verdict: b.verdict, reason: b.reason },
      });
    }
  }

  const total = (decisions) =>
    decisions.reduce(
      (acc, d) => ({
        snapshotReads: acc.snapshotReads + d.cost.snapshotReads,
        expansions: acc.expansions + d.cost.expansions,
        casAttempts: acc.casAttempts + d.cost.casAttempts,
        casMisses: acc.casMisses + d.cost.casMisses,
      }),
      { snapshotReads: 0, expansions: 0, casAttempts: 0, casMisses: 0 },
    );

  return {
    revision,
    candidates: ids,
    snapshotOnly,
    casLedger: casLedgerDecisions,
    disagreements,
    cost: { snapshotOnly: total(snapshotOnly), casLedger: total(casLedgerDecisions) },
    casLog,
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────

function usage() {
  process.stderr.write(`claim-task.ts — two-machine git-branch claiming decision (AC1/AC2/AC4)

Usage:
  node --experimental-strip-types claim-task.ts --task <tasks/<id>.md> [--root <repo>]
       [--in-flight <id1,id2,...>] [--json]

  --task       candidate task file (required)
  --root       repo root (default: auto-detected from the task file)
  --in-flight  explicit comma-separated in-flight peer task ids (the AC2 seam)
  --json       emit the verdict object as JSON

stdout: one line — \`claimable\` | \`already-claimed\` | \`touches-overlap\` (+ reason).
Exit 0 iff claimable; 1 not claimable; 2 usage / missing file.
`);
}


/**
 * CLI main. @param {string[]} argv — process.argv @returns {number} exit code
 */
export function main(argv) {
  const args = argv.slice(2);
  const taskFile = flagValue(args, "--task");
  const rootArg = flagValue(args, "--root");
  const inFlightCsv = flagValue(args, "--in-flight");
  const json = args.includes("--json");

  if (!taskFile) {
    usage();
    return 2;
  }
  if (!fs.existsSync(taskFile)) {
    process.stderr.write(`claim-task: task file not found: ${taskFile}\n`);
    return 2;
  }

  const root = rootArg
    ? path.resolve(rootArg)
    : path.resolve(path.dirname(taskFile), "..");
  const expand = (globs) => expandDeclaredTouches(globs, root);
  const candidateId = path.basename(taskFile, ".md");
  const candidate = parseTouches(fs.readFileSync(taskFile, "utf8"));

  const peers = [];
  if (inFlightCsv) {
    for (const id of inFlightCsv.split(",").map((s) => s.trim()).filter(Boolean)) {
      const f = path.join(root, "tasks", `${id}.md`);
      if (!fs.existsSync(f)) {
        process.stderr.write(`claim-task: --in-flight task file not found: ${f}\n`);
        return 2;
      }
      peers.push({ id, parsed: parseTouches(fs.readFileSync(f, "utf8")) });
    }
  }

  const d = decideClaim(candidate, candidateId, peers, expand);
  if (json) {
    process.stdout.write(JSON.stringify(d) + "\n");
  } else {
    process.stdout.write(`${d.code}: ${d.reason}\n`);
  }
  return d.claimable ? 0 : 1;
}

if (isDirectEntry(import.meta, undefined, "claim-task")) {
  process.exitCode = main(process.argv);
}

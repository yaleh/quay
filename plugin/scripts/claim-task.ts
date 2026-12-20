// claim-task.ts — the two-machine git-branch claiming protocol's PURE decision half plus the
// shared-remote ADMISSION boundary (gap-two-machine-collaboration-git-branch-claiming AC1/AC2/AC4;
// gap-claim-atomic-admission).
//
// Two machines (A and B) execute tasks against a shared bare repo. The claim marker is a branch
// named `task/<id>` on the SHARED BARE REPO — the only truly cross-host state store: telemetry
// inProgress files and worktree directories are LOCAL to one machine (B cannot see A's), whereas
// `git ls-remote` on the shared repo shows both machines' `task/*` branches. Claiming = pushing an
// empty marker commit to `refs/heads/task/<id>`.
//
// ⚠️ The `task/<id>` markers are a CAS PER REF, so two DISTINCT ids never contend with each other:
// a Touches check evaluated against a snapshot and then followed by a distinct-ref push can admit
// TWO overlapping candidates from the same stale snapshot (reproduced by
// plugin/test/claim-overlap-race.test.mjs). The admission boundary is therefore ONE canonical
// claim-state ref — `refs/heads/quay/claim-ledger` (a document listing every live admission and its
// declared Touches) — written with an EXPECTED-OLD-OID compare-and-swap:
//
//   read ledger (complete snapshot) → evaluate Touches → CAS the ledger from the read revision to
//   the revision that includes the candidate → push the `task/<id>` marker.
//
// A CAS miss is NOT a refusal: the candidate re-reads the COMPLETE snapshot and RE-EVALUATES Touches
// (never replays the stale decision). A CAS whose return is AMBIGUOUS (the server may have applied
// it but the response was lost) is reconciled by reading the canonical ref before any retry, so the
// client can neither claim success from an unobserved state nor duplicate its admission. Only the
// single-machine (unset-remote) path is unchanged: it never claims at all.
//
// Division of the module (the same file, two clearly separated halves):
//   • PURE decisions — `decideClaim` and the ledger cycle (`canonicalSnapshotEntries`,
//     `snapshotRevision`, `encode/decodeLedger`, `splitLedgerByLiveness`, `classifyPushResult`,
//     `ledgerAdmissionCycle`, `shadowCompare`). No filesystem, no git; unit-tested directly.
//   • The ADAPTER (`--admit` / `--release-ledger`) — the ONLY impure section, at the bottom: it
//     supplies git-backed `readLedger` / `casLedger` callbacks to the pure cycle, publishes the
//     per-task `task/<id>` marker once the canonical ref admits the candidate, and owns the
//     human/JSON output. It writes only local objects, one transient per-process ref, the canonical
//     claim-state ref, and that ONE marker — all on the EXPLICIT `--remote`; it never guesses a
//     remote. `claim-task.sh` is therefore a thin entry (validate → optional --sync → relay).
//
// Three decision verdicts:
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
// CLI:
//   node --experimental-strip-types claim-task.ts --task tasks/<id>.md --root <repo>
//        [--in-flight <id1,id2,...>] [--json]
//        — the legacy pure decision probe (`--in-flight`: explicit peer ids; exit 0 iff claimable).
//   node --experimental-strip-types claim-task.ts --admit --task tasks/<id>.md --root <repo>
//        --remote <remote> [--check-touches] [--dry-run] [--json]
//        — the shared-remote ADMISSION boundary above, including the marker publication.
//          Exit 0 admitted + marker published (or --dry-run evaluated as claimable);
//          1 refused (a decided verdict — including a marker another writer holds first);
//          2 the canonical state (or the marker) could not be read/written — never a refusal and
//          never a claim presented as published.
//   node --experimental-strip-types claim-task.ts --release-ledger --task <id> --root <repo>
//        --remote <remote>
//        — remove one released admission from the canonical ref by CAS (claim-task.sh
//          `--drop-admission` relays it for release-task.sh, AFTER the marker is deleted; an absent
//          entry is a no-op).
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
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
 * @param {{checkTouches?: boolean}} [opts] — `checkTouches:false` keeps the id-level mutual
 *        exclusion (a task already in-flight is still already-claimed) but skips the Touches
 *        evaluation (the legacy `--check-touches`-absent behavior). Default: evaluate Touches.
 * @returns {{claimable: boolean, code: "claimable"|"already-claimed"|"touches-overlap",
 *            reason: string, overlaps?: string[]}}
 */
export function decideClaim(candidate, candidateId, peers, expand, opts = {}) {
  if (peers.some((p) => p.id === candidateId)) {
    return {
      claimable: false,
      code: "already-claimed",
      reason: `task/${candidateId} is already in-flight on the shared repo (claim branch exists)`,
    };
  }
  if (opts.checkTouches === false) {
    return {
      claimable: true,
      code: "claimable",
      reason: "not in-flight on the shared repo (Touches evaluation not requested)",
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
// WIRED INTO PRODUCTION AS OF gap-claim-atomic-admission: the comparison below is still the shadow
// experiment it was (one frozen snapshot, two policies), but the CANDIDATE ledger policy is now the
// shared-remote admission boundary — claim-task.sh's shared-remote path drives `ledgerAdmissionCycle`
// through the `--admit` adapter against `refs/heads/quay/claim-ledger`. What the shadow showed (a
// semantic decision/cost comparison) is unchanged; what it explicitly did not show (atomicity) is
// carried by plugin/test/claim-protocol-concurrency.test.mjs, never by this comparison.

// ── the canonical claim-state ref (gap-claim-atomic-admission) ──────────────────────────────────
//
// ONE ref holds the complete admitted set, so admission of every distinct task contends on the same
// compare-and-swap. Entries are `{id, touches, admittedAt}`; `touches` is the task's declared
// `## Touches` (globs, verbatim), so a later claimant can evaluate overlap WITHOUT reading the peer's
// task file. `admittedAt` is the epoch ms of the CAS that admitted the entry: it is what keeps an
// admission live in the window between its ledger CAS and its `task/<id>` marker push.
export const CLAIM_LEDGER_REF = "refs/heads/quay/claim-ledger";
export const CLAIM_LEDGER_FILE = "ledger.json";
/** How long an entry may be marker-less and still count as live (its marker push may be in flight). */
export const CLAIM_ADMISSION_GRACE_MS = 120_000;
/** The per-task marker ref (still what `--status` / `--reclaim` / old clients read). */
export function markerRef(taskId) {
  return `refs/heads/task/${taskId}`;
}

/**
 * Canonical form of a claim snapshot: entries sorted by id, each entry's Touches deduplicated and
 * sorted. Same claims ⇒ same revision, no matter how the caller ordered them. Fail-closed: a
 * malformed entry (no id, no touches[] of strings, duplicate id, non-numeric admittedAt) throws
 * rather than being coerced into a comparable shape.
 *
 * `admittedAt` (epoch ms, optional) is carried through canonicalization because it is part of the
 * LEDGER document's meaning (see the liveness rule below). `admissionToken` (optional string) is the
 * IDENTITY of the write that admitted the entry: it is what lets an ambiguous CAS be reconciled as
 * "MY write landed" instead of the weaker "an entry with this id exists" (which a concurrent winner
 * also satisfies). An entry WITHOUT either canonicalizes to the same shape the earlier snapshot-only
 * comparison used, so that comparison is unaffected.
 *
 * @param {Array<{id: string, touches: string[], admittedAt?: number, admissionToken?: string}>} entries
 * @returns {Array<{id: string, touches: string[], admittedAt?: number, admissionToken?: string}>}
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
    const canon = { id: e.id, touches: [...new Set(e.touches)].sort() };
    if (e.admittedAt !== undefined) {
      if (typeof e.admittedAt !== "number" || !Number.isFinite(e.admittedAt)) {
        throw new Error(`claim snapshot: entry ${e.id} has a non-numeric admittedAt`);
      }
      canon.admittedAt = e.admittedAt;
    }
    if (e.admissionToken !== undefined) {
      if (typeof e.admissionToken !== "string" || e.admissionToken.length < 8) {
        throw new Error(`claim snapshot: entry ${e.id} has an unusable admissionToken`);
      }
      canon.admissionToken = e.admissionToken;
    }
    return canon;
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

/**
 * Liveness of the canonical ledger against the remote's `task/*` marker inventory.
 *
 * An entry is LIVE iff either
 *   (a) its `task/<id>` marker ref exists on the remote — the marker is the claim's durable
 *       existence signal (release deletes it, so a released claim stops being live immediately), or
 *   (b) it carries an `admittedAt` no older than `graceMs` — this is the window between an
 *       admission's ledger CAS and the `task/<id>` marker push that follows it. Without (b) two
 *       overlapping candidates could both be admitted from the same pre-marker snapshot, i.e. the
 *       very window this boundary exists to close.
 *
 * An entry with NEITHER (an old-style entry, or one older than the grace window whose marker never
 * appeared) is STALE: it is ignored for the decision and dropped by the next CAS write. There is no
 * third state: every entry is reported in exactly one of `live` / `stale`.
 *
 * @param {{entries: Array<{id: string, touches: string[], admittedAt?: number}>,
 *          markerIds: Set<string>|string[], now: number, graceMs?: number}} args
 * @returns {{live: Array<object>, stale: Array<object>, graceMs: number}}
 */
export function splitLedgerByLiveness({ entries, markerIds, now, graceMs = CLAIM_ADMISSION_GRACE_MS }) {
  if (typeof now !== "number" || !Number.isFinite(now)) throw new Error("splitLedgerByLiveness: now must be epoch ms");
  const markers = markerIds instanceof Set ? markerIds : new Set(markerIds ?? []);
  const live = [];
  const stale = [];
  for (const e of canonicalSnapshotEntries(entries)) {
    if (markers.has(e.id)) {
      live.push(e);
    } else if (typeof e.admittedAt === "number" && now - e.admittedAt <= graceMs) {
      live.push(e); // ledger CAS applied, marker push not observed yet (or clock skew: fail closed)
    } else {
      stale.push(e);
    }
  }
  return { live, stale, graceMs };
}

// ── classifying a CAS attempt's transport result (definite vs ambiguous) ────────────────────────
//
// A push's exit status alone cannot answer "did the canonical ref move?". Three distinguishable
// outcomes matter, and they must NOT collapse into a boolean (hard rule 3b — a reader that cannot
// tell "not applied" from "unknown" turns a lost response into a refusal):
//   applied          — exit 0: the CAS landed. Admission fact.
//   contended        — the server REFUSED the ref update (lease/non-fast-forward). The ref did not
//                      move by us. Decision fact: re-read + re-evaluate.
//   definite-failure — the remote could not be reached at all. Nothing was attempted there. This is
//                      NOT an admission and NOT a refusal: it is "could not evaluate".
//   ambiguous        — the exchange broke after the request may have been applied (hung up, RPC
//                      failed, early EOF, timeout, 5xx). The canonical ref MUST be re-read before
//                      any retry so the client cannot claim from an unobserved state or duplicate.
const AMBIGUOUS_RE = /remote end hung up|RPC failed|early EOF|unexpected disconnect|timed out|timeout|connection reset|broken pipe|HTTP 5\d\d|TLS|SSL|bad response/i;
const CONTENDED_RE = /\[rejected\][^\n]*\((?:stale info|non-fast-forward|fetch first|needs force)\)|stale info|non-fast-forward updates were rejected|fetch first|couldn't find remote ref|cannot lock ref/i;
const DEFINITE_FAILURE_RE = /does not appear to be a git repository|Could not read from remote repository|Repository not found|authentication failed|Permission denied \(publickey\)|invalid gitfile format|unable to access|No such file or directory|not a git repository/i;

/**
 * Classify a push/fetch attempt. `status === 0` is the ONLY applied reading (a non-zero exit is
 * never treated as success), and the UNKNOWN case is reported as `ambiguous` — never as a refusal
 * (that would let a lost response look like a decided verdict).
 *
 * ⚠️ BOTH streams are read: `git push --porcelain` writes the ref rejection reason to STDOUT
 * (`! … [rejected] (stale info)`) and only a generic `error: failed to push some refs` to stderr, so
 * a stderr-only reader classifies every lease rejection as "ambiguous" (measured: two concurrent
 * same-task claims both reported admitted, one via a bogus reconciliation).
 *
 * @param {{status: number|null, stdout?: string, stderr?: string}} result
 * @returns {"applied"|"contended"|"definite-failure"|"ambiguous"}
 */
export function classifyPushResult({ status, stdout = "", stderr = "" }) {
  if (status === 0) return "applied";
  const text = `${String(stdout ?? "")}\n${String(stderr ?? "")}`;
  // Precedence matters: a broken exchange is AMBIGUOUS even if the text also mentions a fatal
  // transport phrase (a mid-transfer hang can carry both), so ambiguity is tested first.
  if (AMBIGUOUS_RE.test(text)) return "ambiguous";
  if (CONTENDED_RE.test(text)) return "contended";
  if (DEFINITE_FAILURE_RE.test(text)) return "definite-failure";
  return "ambiguous";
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
 * The ledger policy: check-plus-admission behind ONE canonical ref.
 *
 *   read ledger (complete snapshot) → evaluate Touches → CAS the ledger from the read revision to
 *   the revision including the candidate.
 *
 * Every CAS outcome is handled as its own case (never collapsed to a boolean):
 *   • applied          → admitted.
 *   • contended        → the ref moved; the COMPLETE snapshot is re-read and Touches RE-EVALUATED
 *                        against it (never a replay of the stale decision).
 *   • ambiguous        → the server may have applied the CAS; the canonical ref is READ before any
 *                        retry. Our entry present ⇒ admitted (reconciled, no duplicate); absent ⇒
 *                        the CAS demonstrably did not land, so the next attempt re-reads and
 *                        re-evaluates (the expected-old-OID CAS makes a retry idempotent); the ref
 *                        unreadable ⇒ `remote-failure`, nothing admitted.
 *   • definite-failure → `remote-failure`: could not evaluate (neither an admission nor a refusal).
 *   • read throws      → `remote-failure` (a canonical state that cannot be read is not evidence of
 *                        anything — in particular not of "free").
 *
 * Exhausting `maxAttempts` is reported as `cas-contended` — a distinct "could not evaluate" verdict,
 * never a refusal and never an admission (fail-closed).
 *
 * @param {{candidateId: string, candidateTouches: string[],
 *          readLedger: () => {revision: string, entries: Array<{id: string, touches: string[], admittedAt?: number}>,
 *                             extraPeers?: Array<{id: string, parsed: {hasSection: boolean, globs: string[]}}>},
 *          casLedger: (args: {expectedRevision: string, entries: Array<{id: string, touches: string[], admittedAt?: number}>})
 *                     => boolean|"applied"|"contended"|"ambiguous"|"definite-failure",
 *          expand: (globs: string[]) => Set<string>, maxAttempts?: number, now?: number,
 *          checkTouches?: boolean}} args
 *        `now` (epoch ms) stamps the candidate entry's `admittedAt`; absent ⇒ the entry carries none
 *        (the pure shadow comparison's shape). `admissionToken` stamps the candidate entry with the
 *        IDENTITY of this write, which is what an ambiguous CAS is reconciled against (see below).
 *        `extraPeers` are peers whose Touches could not be resolved but whose ids must still
 *        exclude a same-id admission.
 * @returns {{policy: string, candidateId: string, admitted: boolean, accepted: boolean, verdict: string,
 *            reason: string, definite: boolean, reconciled: boolean, revision: string|null,
 *            evaluations: Array<{revision: string, attempt: number, peerIds: string[],
 *            verdict: string, expansions: number}>,
 *            casOutcomes: Array<{revision: string, attempt: number, outcome: string}>,
 *            reconciliations: Array<{revision: string, attempt: number, candidatePresent: boolean, ours: boolean}>,
 *            cost: {snapshotReads: number, expansions: number, casAttempts: number, casMisses: number,
 *                   reconcileReads: number}}}
 */
export function ledgerAdmissionCycle({
  candidateId,
  candidateTouches,
  readLedger,
  casLedger,
  expand,
  maxAttempts = 4,
  now,
  checkTouches = true,
  admissionToken,
}) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error("ledgerAdmissionCycle: maxAttempts must be an integer >= 1");
  const candidate = parseTouches(touchesBody(candidateTouches));
  const evaluations = [];
  const casOutcomes = [];
  const reconciliations = [];
  let snapshotReads = 0;
  let expansions = 0;
  let casAttempts = 0;
  let casMisses = 0;
  let reconcileReads = 0;
  let lastRevision = null;

  const result = (fields) => ({
    policy: "cas-ledger",
    candidateId,
    admitted: false,
    accepted: false,
    definite: false,
    reconciled: false,
    revision: lastRevision,
    evaluations,
    casOutcomes,
    reconciliations,
    cost: { snapshotReads, expansions, casAttempts, casMisses, reconcileReads },
    ...fields,
  });

  /** One complete snapshot read. A read that throws is NOT a snapshot: report it, never coerce it. */
  const readFresh = () => {
    snapshotReads += 1;
    try {
      const led = readLedger();
      lastRevision = led.revision;
      return { led, revision: led.revision, entries: canonicalSnapshotEntries(led.entries) };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error(String(err)) };
    }
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const snap = readFresh();
    if (snap.error) {
      return result({
        verdict: "remote-failure",
        definite: true,
        reason: `canonical claim-state ref unreadable (${snap.error.message}) — admission NOT evaluated, nothing written`,
      });
    }
    const { entries, revision, led } = snap;
    const extraPeers = Array.isArray(led.extraPeers) ? led.extraPeers : [];
    const before = expansions;
    const d = decideClaim(candidate, candidateId, [...peerViews(entries), ...extraPeers], (globs) => {
      expansions += 1;
      return expand(globs);
    }, { checkTouches });
    evaluations.push({
      revision,
      attempt,
      peerIds: [...entries.map((e) => e.id), ...extraPeers.map((p) => p.id)].sort(),
      verdict: d.code,
      expansions: expansions - before,
    });
    if (!d.claimable) {
      return result({ verdict: d.code, reason: d.reason });
    }
    casAttempts += 1;
    let outcome;
    try {
      const raw = casLedger({
        expectedRevision: revision,
        entries: canonicalSnapshotEntries([
          ...entries,
          {
            id: candidateId,
            touches: candidateTouches,
            ...(typeof now === "number" ? { admittedAt: now } : {}),
            ...(typeof admissionToken === "string" ? { admissionToken } : {}),
          },
        ]),
      });
      if (raw === true || raw === "applied") outcome = "applied";
      else if (raw === false || raw === "contended") outcome = "contended";
      else if (raw === "ambiguous" || raw === "definite-failure") outcome = raw;
      else throw new Error(`unrecognized CAS outcome ${JSON.stringify(raw)}`);
    } catch (err) {
      // A CAS adapter that cannot even build/send the request produced NO write: definite.
      casOutcomes.push({ revision, attempt, outcome: "definite-failure", error: err.message });
      return result({
        verdict: "remote-failure",
        definite: true,
        reason: `canonical claim-state CAS not attempted (${err.message}) — nothing admitted`,
      });
    }
    casOutcomes.push({ revision, attempt, outcome });
    if (outcome === "applied") {
      return result({
        admitted: true,
        accepted: true,
        verdict: "admitted",
        reason: `ledger CAS at ${revision || "(absent)"} admitted ${candidateId}`,
        revision: revision || null,
      });
    }
    if (outcome === "definite-failure") {
      return result({
        verdict: "remote-failure",
        definite: true,
        reason: `canonical claim-state write failed definitively at ${revision || "(absent)"} — the ref did not move, nothing admitted`,
      });
    }
    if (outcome === "contended") {
      casMisses += 1;
      continue; // a miss is a decision fact: re-read the complete snapshot and re-evaluate
    }
    // ambiguous: the server may have applied the CAS. Read the canonical ref BEFORE any retry.
    reconcileReads += 1;
    const rec = readFresh();
    if (rec.error) {
      return result({
        verdict: "remote-failure",
        definite: true,
        reason: `ambiguous CAS at ${revision || "(absent)"} and the canonical ref could not be re-read (${rec.error.message}) — refusing rather than claiming an unobserved admission`,
      });
    }
    // "An entry with my id exists" is NOT evidence that MY write landed: a concurrent claimant of
    // the SAME task writes exactly such an entry (measured — this is what made two same-task claims
    // both report admitted). Only the admission TOKEN identifies this write's admission.
    const sameId = rec.entries.find((e) => e.id === candidateId) ?? null;
    const candidatePresent = sameId !== null;
    const ours = sameId !== null && (typeof admissionToken !== "string" ? true : sameId.admissionToken === admissionToken);
    reconciliations.push({ revision: rec.revision, attempt, candidatePresent, ours });
    if (ours) {
      return result({
        admitted: true,
        accepted: true,
        reconciled: true,
        verdict: "admitted",
        reason: `ambiguous CAS at ${revision || "(absent)"} reconciled: THIS admission is in the canonical ref ${rec.revision} — admitted once, no retry`,
        revision: rec.revision,
      });
    }
    // Not ours ⇒ our CAS demonstrably did not land (whoever owns the entry, it is not this write).
    // The expected-old-OID CAS makes the retry idempotent, and the next attempt re-reads and
    // re-evaluates — so a same-id concurrent winner is then seen and refused, never double-admitted.
  }
  return result({
    verdict: "cas-contended",
    reason: `ledger CAS missed ${casMisses} time(s) over ${maxAttempts} attempt(s) — admission NOT evaluated`,
  });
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

// ══════════════════════════════════════════════════════════════════════════════════════════════
// THE ADAPTER — the ONLY impure section of this module.
//
// It supplies the pure cycle with git-backed `readLedger` / `casLedger` callbacks for the canonical
// ref, and nothing else: no decision logic lives here (each decision is `decideClaim` /
// `ledgerAdmissionCycle`). Writes are (a) local objects — the new ledger blob/tree/commit — and (b)
// exactly one update to `refs/heads/quay/claim-ledger` on the EXPLICIT `--remote`, through an
// expected-old-OID lease. A transient per-process ref (`refs/quay-claim/observed-<pid>`, deleted in
// a finally block) carries the fetched ledger document without racing a shared FETCH_HEAD.
// ══════════════════════════════════════════════════════════════════════════════════════════════

/** A failure that means "could not evaluate the canonical state" — never a refusal, never admission. */
class DefiniteRemoteError extends Error {
  constructor(message) {
    super(message);
    this.name = "DefiniteRemoteError";
  }
}

function firstLine(text) {
  return String(text ?? "").split("\n").map((s) => s.trim()).filter(Boolean)[0] ?? "no output";
}

/** Deps-aware git invocation: PATH git, the caller's env (so a test harness can interpose one). */
function gitRun(root, args, input) {
  const res = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", error: res.error ?? null };
}

/** The remote's complete ref inventory in ONE network call: the canonical ref + every task marker. */
function readInventory(root, remote) {
  const r = gitRun(root, ["ls-remote", "--heads", remote, CLAIM_LEDGER_REF, "refs/heads/task/*"]);
  if (r.status !== 0) {
    throw new DefiniteRemoteError(`shared remote '${remote}' inventory unreadable (exit ${r.status}): ${firstLine(r.stderr)}`);
  }
  const refs = parseLsRemoteHeads(r.stdout);
  return {
    refs,
    markerIds: deriveInFlightTaskIds(refs),
    ledgerOid: refs.find((x) => x.ref === CLAIM_LEDGER_REF)?.sha ?? null,
  };
}

/**
 * Fetch + decode the canonical ledger document at `oid`. A ref that vanished between the inventory
 * and the fetch is a concurrent writer, not a failure: it reads as an empty ledger (the following
 * CAS then compares against the absent ref and is rejected if anything reappeared).
 */
function readLedgerDocument(root, remote, oid) {
  const tmpRef = `refs/quay-claim/observed-${process.pid}`;
  try {
    const fetched = gitRun(root, ["fetch", "-q", "--no-tags", remote, `+${CLAIM_LEDGER_REF}:${tmpRef}`]);
    if (fetched.status !== 0) {
      const outcome = classifyPushResult({ status: fetched.status, stdout: fetched.stdout, stderr: fetched.stderr });
      if (outcome === "contended") return { entries: [], revision: "" };
      throw new DefiniteRemoteError(`canonical ref ${oid} could not be fetched from '${remote}': ${firstLine(fetched.stderr)}`);
    }
    const shown = gitRun(root, ["show", `${tmpRef}:${CLAIM_LEDGER_FILE}`]);
    if (shown.status !== 0) throw new DefiniteRemoteError(`canonical ref ${oid} carries no readable ${CLAIM_LEDGER_FILE}: ${firstLine(shown.stderr)}`);
    let entries;
    try {
      entries = decodeLedger(shown.stdout);
    } catch (err) {
      throw new DefiniteRemoteError(`canonical ref ${oid} carries an undecodable ledger: ${err.message}`);
    }
    return { entries, revision: oid };
  } finally {
    gitRun(root, ["update-ref", "-d", tmpRef]); // transient local ref only; never a remote write
  }
}

/**
 * Write the canonical ledger with an expected-old-OID compare-and-swap.
 * `expectedRevision` absent/"" ⇒ the ref must NOT exist (creation). The lease is on the remote's
 * OWN observed value, so a ref that moved under us is rejected (contended) and never overwritten.
 */
function casWriteLedger({ root, remote, expectedRevision, entries, message }) {
  const blob = gitRun(root, ["hash-object", "-w", "--stdin"], encodeLedger(entries));
  if (blob.status !== 0) return "definite-failure"; // local object write failed: nothing was sent
  const tree = gitRun(root, ["mktree"], `100644 blob ${blob.stdout.trim()}\t${CLAIM_LEDGER_FILE}\n`);
  if (tree.status !== 0) return "definite-failure";
  const commitArgs = ["commit-tree", tree.stdout.trim()];
  if (expectedRevision) commitArgs.push("-p", expectedRevision);
  commitArgs.push("-m", message);
  const commit = gitRun(root, commitArgs, "");
  if (commit.status !== 0) return "definite-failure";
  const push = gitRun(root, [
    "push",
    "--porcelain",
    `--force-with-lease=${CLAIM_LEDGER_REF}:${expectedRevision}`,
    remote,
    `${commit.stdout.trim()}:${CLAIM_LEDGER_REF}`,
  ]);
  return classifyPushResult({ status: push.status, stdout: push.stdout, stderr: push.stderr });
}

/**
 * The cycle's `readLedger`: ONE inventory read per attempt (complete snapshot), then the ledger
 * document, then the liveness split, then the touches of any marker-only peer. Every view is
 * recorded so the caller (and a conformance test) can see exactly what each attempt decided from.
 */
function makeLedgerReader({ root, remote, checkTouches }) {
  const views = [];
  const read = () => {
    const inv = readInventory(root, remote);
    const doc = inv.ledgerOid ? readLedgerDocument(root, remote, inv.ledgerOid) : { entries: [], revision: "" };
    const now = Date.now();
    const split = splitLedgerByLiveness({ entries: doc.entries, markerIds: inv.markerIds, now });
    const known = new Set(split.live.map((e) => e.id));
    const derived = [];
    const extraPeers = [];
    for (const id of inv.markerIds) {
      if (known.has(id)) continue;
      const file = path.join(root, "tasks", `${id}.md`);
      let parsed = null;
      if (fs.existsSync(file)) parsed = parseTouches(fs.readFileSync(file, "utf8"));
      if (!parsed) {
        if (checkTouches) {
          // Fail closed exactly as the legacy `--in-flight` path did: an in-flight peer whose
          // Touches cannot be read is not evidence of disjointness.
          throw new DefiniteRemoteError(`in-flight task ${id} has no readable local task file (${file}) — Touches cannot be evaluated`);
        }
        extraPeers.push({ id, parsed: parseTouches("") }); // id-exclusion only; Touches not evaluated
        continue;
      }
      derived.push({ id, touches: parsed.globs, admittedAt: now });
    }
    views.push({
      revision: doc.revision,
      markerIds: inv.markerIds,
      ledgerEntries: doc.entries.map((e) => e.id),
      live: split.live.map((e) => e.id),
      stale: split.stale.map((e) => e.id),
      derivedFromMarkers: derived.map((e) => e.id),
      unresolvedMarkers: extraPeers.map((p) => p.id),
    });
    return { revision: doc.revision, entries: [...split.live, ...derived], extraPeers };
  };
  read.views = views;
  return read;
}

function makeLedgerCas({ root, remote, candidateId }) {
  return ({ expectedRevision, entries }) =>
    casWriteLedger({
      root,
      remote,
      expectedRevision,
      entries,
      message: `quay-claim-ledger admit ${candidateId} ${hostname()} ${new Date().toISOString()}`,
    });
}

// ── the per-task marker publication (the durable existence signal; status/reclaim read it) ───────

/**
 * Publish the `task/<id>` marker — an orphan commit on the EMPTY tree whose author date is the claim
 * time, exactly what this protocol has always pushed (status/reclaim/old clients parse nothing but
 * that ref and its author date). The canonical ref has already admitted the candidate when this
 * runs; a rejected marker push therefore means a DIFFERENT writer took the marker first, which the
 * canonical entry then outlives only until the admission grace window (`splitLedgerByLiveness`).
 *
 * @returns {"pushed"|"rejected"|"definite-failure"}
 */
function publishMarker({ root, remote, taskId }) {
  const emptyTree = gitRun(root, ["hash-object", "-w", "-t", "tree", "/dev/null"]);
  if (emptyTree.status !== 0) return "definite-failure";
  const commit = gitRun(root, [
    "commit-tree",
    emptyTree.stdout.trim(),
    "-m",
    `quay-claim ${taskId} ${hostname()} ${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}`,
  ]);
  if (commit.status !== 0) return "definite-failure";
  const push = gitRun(root, ["push", "-q", remote, `${commit.stdout.trim()}:${markerRef(taskId)}`]);
  if (push.status === 0) return "pushed";
  const outcome = classifyPushResult({ status: push.status, stdout: push.stdout, stderr: push.stderr });
  return outcome === "definite-failure" ? "definite-failure" : "rejected";
}
// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────

function usage() {
  process.stderr.write(`claim-task.ts — two-machine git-branch claiming: decision + shared-remote admission

Usage:
  node --experimental-strip-types claim-task.ts --task <tasks/<id>.md> [--root <repo>]
       [--in-flight <id1,id2,...>] [--json]
       legacy pure decision probe (no git side effects)

  node --experimental-strip-types claim-task.ts --admit --task <tasks/<id>.md> --root <repo>
       --remote <remote> [--check-touches] [--dry-run] [--max-attempts <n>] [--json]
       the shared-remote ADMISSION boundary: one canonical ref (refs/heads/quay/claim-ledger),
       expected-old-OID CAS, complete snapshot + Touches re-evaluation after every conflict

  node --experimental-strip-types claim-task.ts --release-ledger --task <id> --root <repo>
       --remote <remote> [--max-attempts <n>]
       remove ONE released admission from the canonical ref by CAS (release-task.sh calls this)

  --task          candidate task file / task id (required)
  --root          repo root (default for the legacy probe: auto-detected from the task file)
  --remote        the explicit shared claim remote (required for --admit / --release-ledger)
  --in-flight     explicit comma-separated in-flight peer task ids (legacy AC2 seam)
  --check-touches evaluate ## Touches overlap as part of the admission decision
  --dry-run       evaluate the admission but write neither the canonical ref nor a marker
  --max-attempts  CAS attempts before reporting cas-contended (default 4)
  --json          emit the result object as one JSON line

Verdicts: claimable | already-claimed | touches-overlap | admitted | cas-contended | remote-failure.
Exit: 0 admitted (or claimable in the legacy probe) · 1 refused / could not evaluate · 2 usage /
missing file / the canonical claim state could not be read or written (definite remote failure).
`);
}

/**
 * The dry-run evaluation: ONE snapshot read + the same pure `decideClaim`, no CAS write. Kept apart
 * from `ledgerAdmissionCycle` so a dry run can never be reported as a CAS attempt.
 */
function evaluateOnly({ readLedger, candidateId, candidateTouches, expand, checkTouches }) {
  const led = readLedger();
  const entries = canonicalSnapshotEntries(led.entries);
  const extraPeers = Array.isArray(led.extraPeers) ? led.extraPeers : [];
  let expansions = 0;
  const counted = (globs) => {
    expansions += 1;
    return expand(globs);
  };
  const d = decideClaim(parseTouches(touchesBody(candidateTouches)), candidateId, [...peerViews(entries), ...extraPeers], counted, { checkTouches });
  return {
    policy: "cas-ledger",
    candidateId,
    admitted: false,
    accepted: d.claimable,
    dryRun: true,
    definite: false,
    reconciled: false,
    verdict: d.code,
    reason: d.reason,
    revision: led.revision || null,
    evaluations: [{
      revision: led.revision,
      attempt: 1,
      peerIds: [...entries.map((e) => e.id), ...extraPeers.map((p) => p.id)].sort(),
      verdict: d.code,
      expansions,
    }],
    casOutcomes: [],
    reconciliations: [],
    cost: { snapshotReads: 1, expansions, casAttempts: 0, casMisses: 0, reconcileReads: 0 },
  };
}

/** Read the positional flags shared by the two impure modes; report the first usage error. */
function impureArgs(args) {  const rootArg = flagValue(args, "--root");
  const remote = flagValue(args, "--remote");
  const maxRaw = flagValue(args, "--max-attempts");
  const maxAttempts = maxRaw === undefined ? 4 : Number.parseInt(maxRaw, 10);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    process.stderr.write(`claim-task: --max-attempts must be an integer >= 1 (got '${maxRaw}')\n`);
    return null;
  }
  if (!remote) {
    process.stderr.write("claim-task: --remote is required for --admit / --release-ledger (no implicit claim remote)\n");
    return null;
  }
  if (!rootArg) {
    process.stderr.write("claim-task: --root is required for --admit / --release-ledger (no implicit working tree)\n");
    return null;
  }
  return { root: path.resolve(rootArg), remote, maxAttempts, json: args.includes("--json") };
}

function admitMain(args) {
  const common = impureArgs(args);
  if (!common) return 2;
  const { root, remote, maxAttempts, json } = common;
  const taskFile = flagValue(args, "--task");
  const checkTouches = args.includes("--check-touches");
  const dryRun = args.includes("--dry-run");
  if (!taskFile) {
    usage();
    return 2;
  }
  if (!fs.existsSync(taskFile)) {
    process.stderr.write(`claim-task: task file not found: ${taskFile}\n`);
    return 2;
  }
  const candidateId = path.basename(taskFile, ".md");
  const candidateTouches = parseTouches(fs.readFileSync(taskFile, "utf8")).globs;
  const expand = (globs) => expandDeclaredTouches(globs, root);
  const readLedger = makeLedgerReader({ root, remote, checkTouches });

  let out;
  try {
    out = dryRun
      ? evaluateOnly({ readLedger, candidateId, candidateTouches, expand, checkTouches })
      : ledgerAdmissionCycle({
          candidateId,
          candidateTouches,
          readLedger,
          casLedger: makeLedgerCas({ root, remote, candidateId }),
          expand,
          maxAttempts,
          now: Date.now(),
          checkTouches,
          admissionToken: `${hostname()}:${process.pid}:${randomBytes(8).toString("hex")}`,
        });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const report = { policy: "cas-ledger", candidateId, admitted: false, accepted: false, definite: true, reconciled: false, verdict: "remote-failure", reason, dryRun };
    if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
    process.stderr.write(`remote-failure: ${reason}\n`);
    return 2;
  }

  // The wrapper is THIN: this adapter owns the whole claim — admission, marker publication, and
  // the human/JSON output — so claim-task.sh only relays a verdict and exit code (the two copies of
  // "how a claim is published" that a bash-side marker push would be are structurally gone).
  let marker = "skipped";
  let couldNotEvaluate = out.definite === true || out.verdict === "cas-contended";
  if (out.admitted && !dryRun) {
    marker = publishMarker({ root, remote, taskId: candidateId });
    if (marker === "definite-failure") couldNotEvaluate = true;
  }
  const report = {
    ...out,
    task: candidateId,
    remote,
    root,
    dryRun,
    checkTouches,
    marker,
    ledgerRef: CLAIM_LEDGER_REF,
    snapshotViews: readLedger.views,
  };
  if (json) process.stdout.write(`${JSON.stringify(report)}\n`);

  if (couldNotEvaluate) {
    // "Could not evaluate" is never a verdict: its cause goes to stderr in every output mode (the
    // JSON report on stdout still carries it, for a caller that only parses stdout).
    process.stderr.write(`remote-failure: ${out.reason}${marker === "definite-failure" ? ` (marker publication could not reach ${remote})` : ""}\n`);
    return 2;
  }
  if (!json) {
    if (out.admitted && marker === "pushed") {
      process.stdout.write(`claimed: task/${candidateId} → ${remote}\n`);
    } else if (out.admitted) {
      process.stdout.write(`already-claimed: task/${candidateId} marker push rejected on ${remote} (another machine claimed the marker first)\n`);
    } else if (dryRun && out.accepted) {
      process.stdout.write(`would-claim: task/${candidateId} → ${remote} (dry-run; no branch pushed)\n`);
    } else {
      process.stdout.write(`${out.verdict}: ${out.reason}\n`);
    }
  }
  if (out.admitted && marker === "pushed") return 0;
  if (dryRun && out.accepted) return 0;
  return 1;
}

function releaseLedgerMain(args) {
  const common = impureArgs(args);
  if (!common) return 2;
  const { root, remote, maxAttempts, json } = common;
  const id = flagValue(args, "--task");
  if (!id) {
    usage();
    return 2;
  }
  const emit = (verdict, reason, extra = {}) => {
    const report = { policy: "cas-ledger-release", task: id, verdict, reason, ledgerRef: CLAIM_LEDGER_REF, ...extra };
    if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
    else process.stdout.write(`${verdict}: ${reason}\n`);
  };
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let inv;
    let doc;
    try {
      inv = readInventory(root, remote);
      doc = inv.ledgerOid ? readLedgerDocument(root, remote, inv.ledgerOid) : { entries: [], revision: "" };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      emit("remote-failure", reason, { definite: true });
      return 2;
    }
    if (!doc.entries.some((e) => e.id === id)) {
      emit("released", `no canonical entry for ${id} (nothing to remove)`);
      return 0;
    }
    const outcome = casWriteLedger({
      root,
      remote,
      expectedRevision: doc.revision,
      entries: doc.entries.filter((e) => e.id !== id),
      message: `quay-claim-ledger release ${id} ${hostname()} ${new Date().toISOString()}`,
    });
    if (outcome === "applied") {
      emit("released", `removed ${id} from ${CLAIM_LEDGER_REF} (CAS at ${doc.revision || "absent"})`);
      return 0;
    }
    if (outcome === "definite-failure") {
      emit("remote-failure", `canonical ref write failed definitively at ${doc.revision || "absent"} — the entry is left in place`, { definite: true });
      return 2;
    }
    if (outcome === "ambiguous") {
      // Reconcile: read the canonical ref; absence of the entry IS the release.
      let after;
      try {
        const inv2 = readInventory(root, remote);
        after = inv2.ledgerOid ? readLedgerDocument(root, remote, inv2.ledgerOid) : { entries: [], revision: "" };
      } catch (err) {
        emit("remote-failure", `ambiguous release CAS and the canonical ref could not be re-read (${err.message})`, { definite: true });
        return 2;
      }
      if (!after.entries.some((e) => e.id === id)) {
        emit("released", `removed ${id} (reconciled after an ambiguous CAS; canonical ref ${after.revision || "absent"})`, { reconciled: true });
        return 0;
      }
    }
    // contended (or an ambiguous CAS that demonstrably did not land): re-read and retry the CAS.
  }
  emit("cas-contended", `release CAS missed ${maxAttempts} time(s) — the canonical entry is left in place`);
  return 2;
}

/**
 * CLI main. @param {string[]} argv — process.argv @returns {number} exit code
 */
export function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--admit")) return admitMain(args);
  if (args.includes("--release-ledger")) return releaseLedgerMain(args);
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

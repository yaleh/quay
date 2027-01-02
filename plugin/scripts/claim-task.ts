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
//     `ledgerAdmissionCycle`, `shadowCompare`, plus the owner-identity half: `nextGeneration`,
//     `identityMatches`, `parseMarkerIdentity`, `formatMarkerMessage`). No filesystem, no git;
//     unit-tested directly.
//   • The ADAPTER (`--admit` / `--reclaim` / `--release`) — the ONLY impure section, at the bottom:
//     it supplies git-backed `readLedger` / `casLedger` callbacks to the pure cycle, publishes the
//     per-task `task/<id>` marker once the canonical ref admits the candidate, and owns the
//     human/JSON output. It writes only local objects, one transient per-process ref, the canonical
//     claim-state ref, that ONE marker, and the OWNER RECORD (below) — all on the EXPLICIT
//     `--remote`; it never guesses a remote. `claim-task.sh` is therefore a thin entry
//     (validate → optional --sync → relay).
//
// ── OWNER GENERATION / RELEASE FENCING (gap-claim-owner-generation-fencing) ────────────────────
//
// A claim's marker lives until somebody RELEASES it, and "release" deletes an existence signal.
// Before this task the release path checked that `task/<id>` existed and then issued an
// UNQUALIFIED delete: an owner whose claim had been RECLAIMED by another machine could delete the
// replacement claim (and drop its canonical entry) if it came back late. Ownership was not an
// identity anybody compared — it was "there is a marker".
//
// The canonical entry is now the OWNERSHIP RECORD. Every admission carries
//     admissionToken  — the identity of the write that admitted it (host:pid:random), and
//     generation      — how many admissions this canonical document has recorded for the task.
// A RECLAIM advances the generation and rotates the token; the marker commit message records the
// same pair (`quay-claim <id> generation=<n> owner=<token> …`).
//
// RELEASE is a compare-and-swap on that identity, not on existence:
//   1. the caller must present the identity it was given (explicit `--owner`/`--generation`, else
//      the per-clone owner record the claim wrote: `<git-common-dir>/quay-claim-owner/<id>.json`);
//   2. that identity must match the CANONICAL entry (the authority), else `stale-owner` — and a
//      stale owner touches NOTHING;
//   3. the marker must carry the SAME generation/token as the entry, else the state is
//      inconsistent and the release refuses (exit 2 — could not evaluate, never a success);
//   4. the marker delete is itself a lease: `git push --delete --force-with-lease=<marker-ref>:<oid>`
//      — the exact commit the check verified, so a replacement marker that appeared in the window
//      makes the delete be REJECTED rather than deleting somebody else's claim;
//   5. only then is the canonical entry dropped, by expected-old-OID CAS that re-checks the same
//      identity on every attempt.
// The identity a stale owner holds keeps pointing at the OLD generation, so after a reclaim it can
// neither delete the new marker nor drop the new entry. Note what fences what: the random
// `admissionToken` is the exact identity (it never repeats, including after a release drops the
// entry and the generation counter restarts); `generation` is the readable cycle counter.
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
//   node --experimental-strip-types claim-task.ts --reclaim --task <id> --root <repo>
//        --remote <remote> [--stale-after <hours>] [--dry-run] [--json]
//        — take over a STALE claim: advance the canonical entry's generation, rotate its owner
//          identity, then republish the marker under a lease on the marker this attempt observed.
//   node --experimental-strip-types claim-task.ts --release --task <id> --root <repo>
//        --remote <remote> [--owner <token>] [--generation <n>] [--dry-run] [--json]
//        — release THIS OWNER's claim: verify the presented identity against the canonical entry,
//          verify the marker carries the same generation, delete it under an oid lease, then drop
//          the entry by identity-checked CAS. Exit 0 released / 1 refused (stale owner, marker
//          moved) / 2 could not evaluate (unreachable, unverifiable identity, CAS exhaustion).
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
 * also satisfies), and it is the exact identity release compares. `generation` (optional positive
 * integer) is how many admissions the canonical document has recorded for that task id; a reclaim
 * advances it and rotates the token. An entry WITHOUT either canonicalizes to the same shape the
 * earlier snapshot-only comparison used, so that comparison is unaffected.
 *
 * @param {Array<{id: string, touches: string[], admittedAt?: number, admissionToken?: string,
 *                generation?: number}>} entries
 * @returns {Array<{id: string, touches: string[], admittedAt?: number, admissionToken?: string,
 *                  generation?: number}>}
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
    if (e.generation !== undefined) {
      if (!Number.isInteger(e.generation) || e.generation < 1) {
        throw new Error(`claim snapshot: entry ${e.id} has a generation that is not a positive integer`);
      }
      canon.generation = e.generation;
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

// ── reading a MARKER publication's outcome (the admission tail's decision) ─────────────────────
//
// Publishing the `task/<id>` marker has the SAME four-outcome shape as the canonical CAS — it can
// land, be refused, never reach the remote, or break after the request may have applied — so its
// vocabulary keeps `classifyPushResult`'s four states apart (`applied` is reported as `pushed`).
//
// ⚠️ THE FOLD THIS REPLACES (gap-cross-project-dogfood-quay-self-usage-c2-up7h5g): `publishMarker`
// used to answer `outcome === "definite-failure" ? "definite-failure" : "rejected"`, collapsing
// `contended` (a decided verdict: another writer holds the marker) and `ambiguous` (NOT a verdict:
// the outcome was never observed) into one value. `--admit` then printed
//     already-claimed: task/<id> … (another machine claimed the marker first)
// and exited 1 for both — but exit 1 is, by claim-task.sh's own contract, "a refusal … a DECIDED
// verdict about an observed canonical state". Measured on a host whose marker push timed out AFTER
// the ledger CAS landed: the shared remote held the ledger ref and NO `task/<id>` marker, i.e.
// nobody had claimed the task, while stdout named another machine and the dispatch step skipped it.
//
// PURE: no filesystem, no git.
const MARKER_STATES = Object.freeze(["pushed", "contended", "definite-failure", "ambiguous"]);

/**
 * @param {"pushed"|"contended"|"definite-failure"|"ambiguous"|"skipped"} marker
 * @param {{admitted?: boolean}} [opts] `admitted` only distinguishes the one legitimate `skipped`
 *   (nothing was admitted, so nothing was attempted).
 * @returns {{published: boolean, refused: boolean, couldNotEvaluate: boolean}} exactly one of the
 *   three is true, and a value this reader cannot explain is `couldNotEvaluate` — never a refusal.
 */
export function readMarkerOutcome(marker, { admitted = false } = {}) {
  switch (marker) {
    case "pushed":
      return { published: true, refused: false, couldNotEvaluate: false };
    case "contended":
      return { published: false, refused: true, couldNotEvaluate: false };
    case "definite-failure":
      return { published: false, refused: false, couldNotEvaluate: true };
    case "ambiguous":
      return { published: false, refused: false, couldNotEvaluate: true };
    case "skipped":
      // No publication was attempted: a non-verdict when nothing was admitted (dry run / an earlier
      // refusal), but an ADMITTED candidate with no marker attempt is could-not-evaluate.
      return { published: false, refused: false, couldNotEvaluate: admitted };
    default:
      // Hard rule 3b: a state this reader does not understand must not take the shape of "refused".
      return { published: false, refused: false, couldNotEvaluate: true };
  }
}

// ── OWNER IDENTITY / GENERATION (gap-claim-owner-generation-fencing) ──────────────────────────
//
// PURE: these four functions decide "who owns this entry" and "what did this marker claim", with no
// filesystem/git. Every one is total on malformed input (a value it cannot parse is `null`/`false`,
// never a coercion into "matches"), because the caller's next act is deleting a remote ref.

/**
 * The generation the NEXT admission of `id` must carry: one more than the highest generation any
 * entry for that id records in the COMPLETE canonical document (stale/liveness-filtered entries
 * included — the counter is a document fact, not a liveness fact). Absent ⇒ 1.
 * @param {Array<{id: string, generation?: number}>} entries
 * @param {string} id
 * @returns {number}
 */
export function nextGeneration(entries, id) {
  let max = 0;
  for (const e of canonicalSnapshotEntries(entries)) {
    if (e.id === id && typeof e.generation === "number" && e.generation > max) max = e.generation;
  }
  return max + 1;
}

/**
 * Does `entry` belong to `identity`? The token is REQUIRED on both sides (an entry without one is
 * legacy/unverifiable ⇒ false, fail-closed). `identity.generation`, when supplied, must also match.
 * @param {{id: string, admissionToken?: string, generation?: number}|null} entry
 * @param {{owner?: string, generation?: number}|null} identity
 * @returns {boolean}
 */
export function identityMatches(entry, identity) {
  if (!entry || !identity) return false;
  if (typeof identity.owner !== "string" || identity.owner.length < 8) return false;
  if (typeof entry.admissionToken !== "string" || entry.admissionToken.length < 8) return false;
  if (entry.admissionToken !== identity.owner) return false;
  if (identity.generation !== undefined && entry.generation !== identity.generation) return false;
  return true;
}

/**
 * The owner identity a marker commit message records, or `null` for a legacy/unparseable message.
 * @param {string} subject — `git log -1 --format=%s`
 * @returns {{taskId: string, generation: number, owner: string}|null}
 */
export function parseMarkerIdentity(subject) {
  const m = /^\s*quay-claim\s+(\S+)\s+generation=(\d+)\s+owner=(\S+)/.exec(String(subject ?? ""));
  if (!m) return null;
  const generation = Number(m[2]);
  if (!Number.isInteger(generation) || generation < 1) return null;
  if (m[3].length < 8) return null; // same usability floor as the canonical entry
  return { taskId: m[1], generation, owner: m[3] };
}

/**
 * The marker commit message this protocol publishes. Generation and owner are IN the message so the
 * marker can be checked against the canonical entry before it is deleted.
 * @param {{taskId: string, generation: number, owner: string, host: string, iso: string}} args
 * @returns {string}
 */
export function formatMarkerMessage({ taskId, generation, owner, host, iso }) {
  if (!Number.isInteger(generation) || generation < 1) throw new Error("formatMarkerMessage: generation must be a positive integer");
  if (typeof owner !== "string" || owner.length < 8) throw new Error("formatMarkerMessage: owner identity required");
  return `quay-claim ${taskId} generation=${generation} owner=${owner} ${host} ${iso}`;
}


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
  let admittedGeneration = null;

  const result = (fields) => ({
    policy: "cas-ledger",
    candidateId,
    admitted: false,
    accepted: false,
    definite: false,
    reconciled: false,
    generation: admittedGeneration,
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
    // The generation is a fact of the COMPLETE document read for THIS attempt (never of an earlier
    // attempt): a CAS conflict re-reads, and the retried admission takes the next number it sees.
    const generation = nextGeneration(Array.isArray(led.allEntries) ? led.allEntries : entries, candidateId);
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
            generation,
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
      admittedGeneration = generation;
      return result({
        admitted: true,
        accepted: true,
        verdict: "admitted",
        reason: `ledger CAS at ${revision || "(absent)"} admitted ${candidateId} (generation ${generation})`,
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
      admittedGeneration = generation;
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
    return { revision: doc.revision, entries: [...split.live, ...derived], extraPeers, allEntries: doc.entries };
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
 * that ref and its author date). The message now also carries `generation=<n> owner=<token>`, which
 * is what a later RELEASE checks against the canonical entry before it may delete the marker.
 *
 * `expectedOid` (reclaim) turns the push into a lease on the marker this attempt observed: a marker
 * that moved in between makes the push be REJECTED rather than overwriting a newer claim.
 *
 * @returns {"pushed"|"contended"|"definite-failure"|"ambiguous"} — the classifier's four states,
 *   `applied` being reported as `pushed`. Both non-admissions are `definite-failure` (the remote was
 *   never reached: nothing was attempted there) and `ambiguous` (the exchange broke after the request
 *   may have applied: the outcome was never observed) — and `contended` (the remote REFUSED the ref
 *   update) is the ONLY one that means another writer holds the marker. Use `readMarkerOutcome` to
 *   turn this into a decision; do NOT compare it against a single value.
 */
function publishMarker({ root, remote, taskId, generation, owner, expectedOid }) {
  const emptyTree = gitRun(root, ["hash-object", "-w", "-t", "tree", "/dev/null"]);
  if (emptyTree.status !== 0) return "definite-failure";
  const commit = gitRun(root, [
    "commit-tree",
    emptyTree.stdout.trim(),
    "-m",
    formatMarkerMessage({
      taskId,
      generation,
      owner,
      host: hostname(),
      iso: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    }),
  ]);
  if (commit.status !== 0) return "definite-failure";
  const pushArgs = ["push", "-q"];
  if (expectedOid) pushArgs.push(`--force-with-lease=${markerRef(taskId)}:${expectedOid}`);
  pushArgs.push(remote, `${commit.stdout.trim()}:${markerRef(taskId)}`);
  const push = gitRun(root, pushArgs);
  if (push.status === 0) return "pushed";
  const outcome = classifyPushResult({ status: push.status, stdout: push.stdout, stderr: push.stderr });
  // Pass the classifier's answer through UNCHANGED (only `applied` is renamed): any extra mapping
  // here is a fold, and folding `ambiguous` into a refusal makes a lost response look like a decided
  // verdict about another machine's claim.
  return outcome === "applied" ? "pushed" : outcome;
}

/**
 * Delete the `task/<id>` marker IFF the remote still holds exactly `expectedOid`
 * (`git push --delete --force-with-lease=<ref>:<oid>`). This is the destructive step of a release:
 * the lease is what makes it a compare-and-swap on the marker the caller verified, so a replacement
 * marker is never deleted.
 * @returns {"applied"|"contended"|"definite-failure"|"ambiguous"}
 */
function deleteMarker({ root, remote, taskId, expectedOid }) {
  const push = gitRun(root, [
    "push",
    "--porcelain",
    "--delete",
    `--force-with-lease=${markerRef(taskId)}:${expectedOid}`,
    remote,
    markerRef(taskId),
  ]);
  return classifyPushResult({ status: push.status, stdout: push.stdout, stderr: push.stderr });
}

/**
 * Read one marker commit's subject + author date through a transient per-process ref (the same
 * pattern as the ledger fetch, so two concurrent clients never race a shared FETCH_HEAD). The oid
 * is compared with the inventory's: a marker that moved between the inventory and this fetch is
 * reported as `{moved: true}` — a decision fact, never silently the fetched content.
 * @returns {{ok: true, oid: string, subject: string, authorDate: number, identity: object|null}|{ok: false, moved?: boolean, error?: string}}
 */
function readMarker({ root, remote, taskId, expectedOid }) {
  const tmpRef = `refs/quay-claim/marker-${process.pid}`;
  try {
    const fetched = gitRun(root, ["fetch", "-q", "--no-tags", remote, `+${markerRef(taskId)}:${tmpRef}`]);
    if (fetched.status !== 0) {
      const outcome = classifyPushResult({ status: fetched.status, stdout: fetched.stdout, stderr: fetched.stderr });
      if (outcome === "contended") return { ok: false, moved: true };
      return { ok: false, error: `marker ${markerRef(taskId)} could not be fetched: ${firstLine(fetched.stderr)}` };
    }
    const oid = gitRun(root, ["rev-parse", tmpRef]).stdout.trim();
    if (expectedOid && oid !== expectedOid) return { ok: false, moved: true };
    const shown = gitRun(root, ["log", "-1", "--format=%s%n%at", tmpRef]);
    if (shown.status !== 0) return { ok: false, error: `marker ${oid} unreadable: ${firstLine(shown.stderr)}` };
    const [subject, at] = shown.stdout.split("\n");
    const authorDate = Number(at);
    if (!Number.isFinite(authorDate)) return { ok: false, error: `marker ${oid} has no readable author date` };
    return { ok: true, oid, subject, authorDate, identity: parseMarkerIdentity(subject) };
  } finally {
    gitRun(root, ["update-ref", "-d", tmpRef]);
  }
}

// ── the per-clone OWNER RECORD (the identity a release must present) ─────────────────────────────
//
// The claim hands each owner an identity (generation + token). Persisting it under the clone's git
// common dir — never the working tree, never a tracked path — is what lets `release-task.sh <id>`
// keep its simple invocation while still fencing: a machine that reclaimed or never claimed holds a
// DIFFERENT record, so its release is refused by the canonical comparison. An explicit
// `--owner`/`--generation` overrides the record; with neither, a live claim is unverifiable and the
// release refuses (exit 2) rather than deleting on existence alone.

/** Write the owner record for `id` (best-effort: a claim already succeeded remotely). */
function writeOwnerRecord({ root, remote, taskId, generation, owner }) {
  try {
    const dir = gitRun(root, ["rev-parse", "--git-common-dir"]);
    if (dir.status !== 0) return false;
    const base = path.resolve(root, dir.stdout.trim());
    const ownerDir = path.join(base, "quay-claim-owner");
    fs.mkdirSync(ownerDir, { recursive: true });
    const file = path.join(ownerDir, `${taskId}.json`);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify({ task: taskId, generation, owner, remote, claimedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** Remove the owner record for `id` (after a completed release; absent is fine). */
function clearOwnerRecord({ root, taskId }) {
  try {
    const dir = gitRun(root, ["rev-parse", "--git-common-dir"]);
    if (dir.status !== 0) return;
    fs.rmSync(path.join(path.resolve(root, dir.stdout.trim()), "quay-claim-owner", `${taskId}.json`), { force: true });
  } catch {
    /* best-effort */
  }
}

/**
 * The owner identity this clone recorded for `id`, or a reason it cannot be used.
 * @returns {{identity?: {owner: string, generation: number}, error?: string}}
 */
function readOwnerRecord({ root, remote, taskId }) {
  let base;
  const dir = gitRun(root, ["rev-parse", "--git-common-dir"]);
  if (dir.status !== 0) return { error: "this checkout has no readable git common dir" };
  base = path.resolve(root, dir.stdout.trim());
  const file = path.join(base, "quay-claim-owner", `${taskId}.json`);
  if (!fs.existsSync(file)) return { error: `no owner record for ${taskId} in this clone (${file})` };
  let rec;
  try {
    rec = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return { error: `owner record ${file} is unreadable (${err.message})` };
  }
  if (!rec || rec.task !== taskId) return { error: `owner record ${file} does not describe ${taskId}` };
  if (typeof rec.owner !== "string" || rec.owner.length < 8) return { error: `owner record ${file} carries no usable owner identity` };
  if (!Number.isInteger(rec.generation) || rec.generation < 1) return { error: `owner record ${file} carries no usable generation` };
  if (rec.remote !== remote) return { error: `owner record ${file} was written for remote '${rec.remote}', not '${remote}'` };
  return { identity: { owner: rec.owner, generation: rec.generation } };
}

/** A fresh owner identity for one admission write (`host:pid:random`, ≥8 chars by construction). */
function newOwnerToken() {
  return `${hostname()}:${process.pid}:${randomBytes(8).toString("hex")}`;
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

  node --experimental-strip-types claim-task.ts --reclaim --task <id> --root <repo>
       --remote <remote> [--stale-after <hours>] [--max-attempts <n>] [--dry-run] [--json]
       take over a STALE claim: advance the canonical entry's generation, rotate its owner
       identity, then republish the marker under a lease on the marker this attempt observed

  node --experimental-strip-types claim-task.ts --release --task <id> --root <repo>
       --remote <remote> [--owner <token>] [--generation <n>] [--max-attempts <n>] [--dry-run] [--json]
       release THIS owner's claim: the presented identity must match the canonical entry, the
       marker must carry the same generation, and the marker delete is leased on its exact oid

  --task          candidate task file (--admit) / task id (--reclaim, --release)
  --root          repo root (default for the legacy probe: auto-detected from the task file)
  --remote        the explicit shared claim remote (required for every impure mode)
  --in-flight     explicit comma-separated in-flight peer task ids (legacy AC2 seam)
  --check-touches evaluate ## Touches overlap as part of the admission decision
  --stale-after   (--reclaim) only take over a marker older than this many hours (default 6)
  --owner         (--release) the exact identity the claim/reclaim returned (default: the owner
                  record this clone wrote, <git-common-dir>/quay-claim-owner/<id>.json)
  --generation    (--release) the generation the claim/reclaim returned; default: the owner record
  --dry-run       evaluate only: write neither the canonical ref nor a marker, and delete nothing
  --max-attempts  CAS attempts before reporting cas-contended (default 4)
  --json          emit the result object as one JSON line

Verdicts: claimable | already-claimed | touches-overlap | admitted | reclaimed | released |
          stale-owner | cas-contended | remote-failure.
Exit: 0 admitted / reclaimed / released (or claimable in the legacy probe) · 1 refused: a DECIDED
verdict about an observed state (already-claimed, touches-overlap, not stale, stale-owner, marker
moved) · 2 could not evaluate: usage, unreachable remote, an unverifiable/absent owner identity, or
a canonical state that could not be read or written (never a refusal, never an admission).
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

/** Read the positional flags shared by the impure modes; report the first usage error. */
function impureArgs(args) {  const rootArg = flagValue(args, "--root");
  const remote = flagValue(args, "--remote");
  const maxRaw = flagValue(args, "--max-attempts");
  const maxAttempts = maxRaw === undefined ? 4 : Number.parseInt(maxRaw, 10);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    process.stderr.write(`claim-task: --max-attempts must be an integer >= 1 (got '${maxRaw}')\n`);
    return null;
  }
  if (!remote || remote.startsWith("-")) {
    process.stderr.write("claim-task: --remote is required for the impure modes (no implicit claim remote)\n");
    return null;
  }
  if (!rootArg || rootArg.startsWith("-")) {
    process.stderr.write("claim-task: --root is required for the impure modes (no implicit working tree)\n");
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
  const admissionToken = newOwnerToken();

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
          admissionToken,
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
    marker = publishMarker({
      root,
      remote,
      taskId: candidateId,
      generation: out.generation,
      owner: admissionToken,
    });
    // An unverified publication is NOT a refusal: the ledger CAS already admitted this candidate,
    // so reporting a peer's claim would both lie about who holds the task and exit 1 (a decided
    // verdict), which the dispatch step reads as "skip it".
    if (readMarkerOutcome(marker, { admitted: true }).couldNotEvaluate) couldNotEvaluate = true;
    if (marker === "pushed") {
      // The identity this admission was granted is what THIS clone may later release with.
      writeOwnerRecord({ root, remote, taskId: candidateId, generation: out.generation, owner: admissionToken });
    }
  }
  const markerReading = readMarkerOutcome(marker, { admitted: out.admitted === true });
  const report = {
    ...out,
    task: candidateId,
    remote,
    root,
    dryRun,
    checkTouches,
    marker,
    owner: admissionToken,
    generation: out.generation,
    ledgerRef: CLAIM_LEDGER_REF,
    snapshotViews: readLedger.views,
  };
  if (json) process.stdout.write(`${JSON.stringify(report)}\n`);

  if (couldNotEvaluate) {
    // "Could not evaluate" is never a verdict: its cause goes to stderr in every output mode (the
    // JSON report on stdout still carries it, for a caller that only parses stdout).
    const markerCause = marker === "definite-failure"
      ? ` (marker publication could not reach ${remote})`
      : marker === "ambiguous"
        ? ` (the task/${candidateId} marker publication is UNVERIFIED: the push broke after the request may have applied, so ${remote} may or may not hold it — re-read with 'claim-task.sh --status ${candidateId} --remote ${remote}' before retrying; nothing here says another machine claimed it)`
        : "";
    process.stderr.write(`remote-failure: ${out.reason}${markerCause}\n`);
    return 2;
  }
  if (!json) {
    if (markerReading.published) {
      process.stdout.write(`claimed: task/${candidateId} → ${remote} (generation ${out.generation})\n`);
    } else if (markerReading.refused) {
      process.stdout.write(`already-claimed: task/${candidateId} marker push rejected on ${remote} (another machine claimed the marker first)\n`);
    } else if (dryRun && out.accepted) {
      process.stdout.write(`would-claim: task/${candidateId} → ${remote} (dry-run; no branch pushed)\n`);
    } else {
      process.stdout.write(`${out.verdict}: ${out.reason}\n`);
    }
  }
  if (markerReading.published) return 0;
  if (dryRun && out.accepted) return 0;
  return 1;
}

// ── --reclaim: take over a STALE claim by advancing its owner generation ───────────────────────

/** The marker oid in an inventory, or null (a pure read of the ONE inventory call). */
function inventoryMarkerOid(inv, taskId) {
  return inv.refs.find((r) => r.ref === markerRef(taskId))?.sha ?? null;
}

/**
 * `--reclaim`: a claim whose marker is older than `--stale-after` hours may be taken over. The
 * takeover is a canonical CAS that ADVANCES the generation and ROTATES the owner token, then a
 * leased marker push. The marker this attempt observed is the lease base, so a claim that moved
 * (another reclaim, a release, a fresh publication) makes the push be rejected instead of
 * overwriting it; and a CAS conflict re-reads the COMPLETE state and re-evaluates staleness — the
 * old decision is never replayed.
 */
function reclaimMain(args) {
  const common = impureArgs(args);
  if (!common) return 2;
  const { root, remote, maxAttempts, json } = common;
  const id = flagValue(args, "--task");
  const dryRun = args.includes("--dry-run");
  if (!id || typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
    process.stderr.write(`claim-task: --reclaim needs one task id matching ^[A-Za-z0-9][A-Za-z0-9._-]*$ (got '${id ?? ""}')\n`);
    return 2;
  }
  const staleRaw = flagValue(args, "--stale-after");
  const staleAfter = staleRaw === undefined ? 6 : Number(staleRaw);
  if (!Number.isFinite(staleAfter) || staleAfter < 0) {
    process.stderr.write(`claim-task: --stale-after must be a non-negative number of hours (got '${staleRaw}')\n`);
    return 2;
  }
  const emit = (verdict, reason, extra = {}) => {
    const report = { policy: "cas-ledger-reclaim", task: id, verdict, reason, ledgerRef: CLAIM_LEDGER_REF, ...extra };
    if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
    else process.stdout.write(`${verdict}: ${reason}\n`);
    // "Could not evaluate" is never a verdict: its cause goes to stderr in every output mode.
    if (extra.definite === true || verdict === "remote-failure" || verdict === "cas-contended") {
      process.stderr.write(`remote-failure: ${reason}\n`);
    }
  };

  const owner = newOwnerToken();
  let observedMarkerOid = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let inv;
    let doc;
    let marker;
    try {
      inv = readInventory(root, remote);
      const markerOid = inventoryMarkerOid(inv, id);
      if (!markerOid) {
        emit("unclaimed", `task/${id} has no claim marker on ${remote} (nothing to reclaim — claim it normally)`);
        return 1;
      }
      // The staleness decision is bound to a marker THIS attempt observed: a marker that moved since
      // the previous attempt is a different claim, so its staleness must be re-evaluated, not reused.
      if (attempt > 1 && observedMarkerOid !== null && markerOid !== observedMarkerOid) {
        emit("reclaim-refused", `task/${id} claim marker moved concurrently on ${remote} — not taking over a claim this attempt did not observe`);
        return 1;
      }
      observedMarkerOid = markerOid;
      doc = inv.ledgerOid ? readLedgerDocument(root, remote, inv.ledgerOid) : { entries: [], revision: "" };
      marker = readMarker({ root, remote, taskId: id, expectedOid: markerOid });
    } catch (err) {
      emit("remote-failure", err instanceof Error ? err.message : String(err), { definite: true });
      return 2;
    }
    if (!marker.ok) {
      if (marker.moved) {
        emit("reclaim-refused", `task/${id} claim marker moved concurrently on ${remote} — not taking over a claim this attempt did not observe`);
        return 1;
      }
      emit("remote-failure", marker.error, { definite: true });
      return 2;
    }
    const ageHours = (Date.now() / 1000 - marker.authorDate) / 3600;
    if (ageHours < staleAfter) {
      emit("reclaim-refused", `task/${id} claim is ${ageHours.toFixed(1)}h old (< ${staleAfter}h) — not stale`);
      return 1;
    }
    const prev = doc.entries.find((e) => e.id === id) ?? null;
    const generation = Math.max(prev?.generation ?? 0, marker.identity?.generation ?? 0) + 1;
    let touches = prev?.touches;
    if (!Array.isArray(touches)) {
      const file = path.join(root, "tasks", `${id}.md`);
      touches = fs.existsSync(file) ? parseTouches(fs.readFileSync(file, "utf8")).globs : [];
    }
    if (dryRun) {
      emit("would-reclaim", `task/${id} claim is ${ageHours.toFixed(1)}h old — would take it over as generation ${generation} (dry-run; nothing written)`, { generation });
      return 0;
    }
    // The write set is the LIVE canonical set with this id replaced by OUR entry: stale entries are
    // dropped by the same liveness rule admission uses (their markers are gone / grace expired).
    const split = splitLedgerByLiveness({ entries: doc.entries, markerIds: inv.markerIds, now: Date.now() });
    const entries = canonicalSnapshotEntries([
      ...split.live.filter((e) => e.id !== id),
      { id, touches, admittedAt: Date.now(), admissionToken: owner, generation },
    ]);
    const outcome = casWriteLedger({
      root,
      remote,
      expectedRevision: doc.revision,
      entries,
      message: `quay-claim-ledger reclaim ${id} generation=${generation} ${hostname()} ${new Date().toISOString()}`,
    });
    if (outcome === "definite-failure") {
      emit("remote-failure", `canonical ref write failed definitively at ${doc.revision || "absent"} — the claim is NOT taken over`, { definite: true });
      return 2;
    }
    if (outcome === "contended") continue; // re-read the COMPLETE state and re-evaluate
    if (outcome === "ambiguous") {
      // The server may have applied it: read the canonical ref before any retry.
      let after;
      try {
        const inv2 = readInventory(root, remote);
        after = inv2.ledgerOid ? readLedgerDocument(root, remote, inv2.ledgerOid) : { entries: [], revision: "" };
      } catch (err) {
        emit("remote-failure", `ambiguous reclaim CAS and the canonical ref could not be re-read (${err.message}) — refusing rather than claiming an unobserved takeover`, { definite: true });
        return 2;
      }
      const mine = after.entries.find((e) => e.id === id) ?? null;
      const ours = mine !== null && mine.admissionToken === owner && mine.generation === generation;
      if (!ours) continue; // demonstrably not applied (or superseded): re-read and re-evaluate
    }
    // The canonical entry names us at `generation`. Republish the marker under a lease on the marker
    // we verified; a REFUSED push means the claim moved, and an UNVERIFIED one means the exchange
    // broke — either way the takeover is REPORTED incomplete (and the unverified case is also a
    // could-not-evaluate whose cause goes to stderr, never a decided verdict).
    const published = publishMarker({ root, remote, taskId: id, generation, owner, expectedOid: observedMarkerOid });
    if (published === "pushed") {
      writeOwnerRecord({ root, remote, taskId: id, generation, owner });
      emit("reclaimed", `task/${id} (took over stale claim on ${remote}) generation=${generation}`, { generation, owner, marker: "pushed" });
      return 0;
    }
    const publishedReading = readMarkerOutcome(published);
    emit(
      "reclaim-incomplete",
      `canonical entry for task/${id} advanced to generation ${generation} but the marker push was ${published} — the claim is NOT republished (the marker still names the previous owner); re-run reclaim after the admission grace window (${CLAIM_ADMISSION_GRACE_MS}ms)`,
      { generation, owner, marker: published, definite: publishedReading.couldNotEvaluate },
    );
    return 2;
  }
  emit("cas-contended", `reclaim CAS missed ${maxAttempts} time(s) — the claim is NOT taken over`, { generation: null });
  return 2;
}

// ── --release: delete the marker and drop the entry of THIS owner, under CAS ───────────────────

/**
 * `--release`: the identity a caller presents (flags, else this clone's owner record) must match the
 * CANONICAL entry, the marker must agree with that entry, the marker delete is leased on the exact
 * oid the check verified, and the entry is then dropped by expected-old-OID CAS that re-checks the
 * identity. A stale owner therefore deletes NOTHING; a transport that cannot be read/written exits 2
 * with no success-shaped line; an ambiguous result is reconciled by reading the remote.
 */
function releaseMain(args) {
  const common = impureArgs(args);
  if (!common) return 2;
  const { root, remote, maxAttempts, json } = common;
  const id = flagValue(args, "--task");
  const dryRun = args.includes("--dry-run");
  if (!id || typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
    process.stderr.write(`claim-task: --release needs one task id matching ^[A-Za-z0-9][A-Za-z0-9._-]*$ (got '${id ?? ""}')\n`);
    return 2;
  }
  const emit = (verdict, reason, extra = {}) => {
    const report = { policy: "cas-ledger-release", task: id, verdict, reason, remote, ledgerRef: CLAIM_LEDGER_REF, ...extra };
    if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
    else process.stdout.write(`${verdict}: ${reason}\n`);
    // "Could not evaluate" is never a verdict: its cause goes to stderr in every output mode.
    if (extra.definite === true || verdict === "remote-failure" || verdict === "cas-contended") {
      process.stderr.write(`remote-failure: ${reason}\n`);
    }
  };

  const ownerFlag = flagValue(args, "--owner");
  const genRaw = flagValue(args, "--generation");
  let identity = null;
  let identityError = null;
  if (ownerFlag !== undefined) {
    let generation;
    if (genRaw !== undefined) {
      generation = Number(genRaw);
      if (!Number.isInteger(generation) || generation < 1) {
        process.stderr.write(`claim-task: --generation must be a positive integer (got '${genRaw}')\n`);
        return 2;
      }
    }
    identity = { owner: ownerFlag, ...(generation === undefined ? {} : { generation }) };
  } else {
    const rec = readOwnerRecord({ root, remote, taskId: id });
    if (rec.identity) identity = rec.identity;
    else identityError = rec.error;
  }

  let markerDeleted = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let inv;
    let doc;
    let markerOid;
    try {
      inv = readInventory(root, remote);
      markerOid = inventoryMarkerOid(inv, id);
      doc = inv.ledgerOid ? readLedgerDocument(root, remote, inv.ledgerOid) : { entries: [], revision: "" };
    } catch (err) {
      emit("remote-failure", err instanceof Error ? err.message : String(err), { definite: true });
      return 2;
    }
    const entry = doc.entries.find((e) => e.id === id) ?? null;
    if (!markerOid && !entry) {
      clearOwnerRecord({ root, taskId: id });
      emit("released", `task/${id} not claimed on ${remote} (nothing to release)`);
      return 0;
    }
    if (!identity) {
      // "Somebody holds a claim" is not evidence that THIS caller owns it.
      emit(
        "remote-failure",
        `cannot prove ownership of task/${id} on ${remote}: ${identityError ?? "no owner identity presented"} — pass --owner/--generation, or release from the clone that claimed it (nothing deleted)`,
        { definite: true },
      );
      return 2;
    }
    if (!entry) {
      emit(
        "remote-failure",
        `task/${id} has a marker on ${remote} but no canonical entry — ownership cannot be verified, nothing deleted`,
        { definite: true },
      );
      return 2;
    }
    if (!identityMatches(entry, identity)) {
      emit(
        "release-refused",
        `stale-owner: the canonical entry for task/${id} belongs to generation ${entry.generation ?? "unrecorded"}, not to the identity presented (generation ${identity.generation ?? "unrecorded"}); the current claim was NOT touched`,
        { staleOwner: true, markerUntouched: true, marker: "kept", generation: entry.generation ?? null },
      );
      return 1;
    }
    if (markerOid) {
      const marker = readMarker({ root, remote, taskId: id, expectedOid: markerOid });
      if (!marker.ok) {
        if (marker.moved) continue; // the marker moved: re-read, re-verify, re-decide
        emit("remote-failure", marker.error, { definite: true });
        return 2;
      }
      if (!marker.identity) {
        emit("remote-failure", `marker ${marker.oid} for task/${id} carries no generation/owner (legacy marker) — refusing to delete an unverifiable claim`, { definite: true });
        return 2;
      }
      if (marker.identity.owner !== entry.admissionToken || marker.identity.generation !== entry.generation) {
        emit(
          "remote-failure",
          `marker ${marker.oid} records generation ${marker.identity.generation} but the canonical entry records ${entry.generation} — state disagrees, nothing deleted`,
          { definite: true },
        );
        return 2;
      }
      if (dryRun) {
        emit("would-release", `task/${id} from ${remote} as generation ${entry.generation} (dry-run; nothing deleted)`);
        return 0;
      }
      const deleted = deleteMarker({ root, remote, taskId: id, expectedOid: marker.oid });
      if (deleted === "definite-failure") {
        emit("remote-failure", `task/${id} marker delete could not reach ${remote} — nothing changed`, { definite: true });
        return 2;
      }
      if (deleted !== "applied") {
        // The lease was refused: did somebody else delete it, or did a replacement marker appear?
        let nowOid;
        try {
          nowOid = inventoryMarkerOid(readInventory(root, remote), id);
        } catch (err) {
          emit("remote-failure", `task/${id} marker delete was ${deleted} and the remote could not be re-read (${err.message}) — release state unknown`, { definite: true });
          return 2;
        }
        if (nowOid) {
          emit(
            "release-failed",
            `task/${id} marker changed concurrently on ${remote} (leases differ) — the current claim was NOT released and nothing else was changed`,
            { staleOwner: true, markerUntouched: true, marker: "kept" },
          );
          return 1;
        }
        // The marker is gone: the release did land (our delete was applied even though the response
        // was lost, or a concurrent releaser removed it). Proceed to drop the entry.
      }
      markerDeleted = true;
    }
    if (dryRun) {
      emit("would-release", `task/${id} from ${remote} as generation ${entry.generation} (dry-run; nothing deleted)`);
      return 0;
    }
    const outcome = casWriteLedger({
      root,
      remote,
      expectedRevision: doc.revision,
      entries: doc.entries.filter((e) => e.id !== id),
      message: `quay-claim-ledger release ${id} generation=${entry.generation} ${hostname()} ${new Date().toISOString()}`,
    });
    if (outcome === "applied") {
      clearOwnerRecord({ root, taskId: id });
      emit("released", `task/${id} (generation ${entry.generation}) released on ${remote}${markerDeleted ? " — marker deleted and canonical entry dropped" : " — canonical entry dropped"}`, { generation: entry.generation, marker: markerDeleted ? "deleted" : "absent" });
      return 0;
    }
    if (outcome === "definite-failure") {
      emit("remote-failure", `canonical ref write failed definitively at ${doc.revision || "absent"} — the canonical entry is left in place`, { definite: true });
      return 2;
    }
    if (outcome === "ambiguous") {
      let after;
      try {
        const inv2 = readInventory(root, remote);
        after = inv2.ledgerOid ? readLedgerDocument(root, remote, inv2.ledgerOid) : { entries: [], revision: "" };
      } catch (err) {
        emit("remote-failure", `ambiguous release CAS and the canonical ref could not be re-read (${err.message}) — refusing rather than claiming an unobserved release`, { definite: true });
        return 2;
      }
      if (!after.entries.some((e) => e.id === id)) {
        clearOwnerRecord({ root, taskId: id });
        emit("released", `task/${id} released (reconciled after an ambiguous CAS; canonical ref ${after.revision || "absent"})`, { reconciled: true, marker: markerDeleted ? "deleted" : "absent" });
        return 0;
      }
      const nowEntry = after.entries.find((e) => e.id === id) ?? null;
      if (nowEntry && !identityMatches(nowEntry, identity)) {
        emit(
          "release-refused",
          `stale-owner: a concurrent writer advanced task/${id} to generation ${nowEntry.generation ?? "unrecorded"} while this release was in flight${markerDeleted ? " (this release's marker was already deleted)" : ""}; the canonical entry was left in place`,
          { staleOwner: true, markerUntouched: !markerDeleted },
        );
        return 1;
      }
      continue; // ours and still present: our CAS demonstrably did not land; retry against the fresh revision
    }
    // contended: re-read the COMPLETE state, re-verify the identity and the marker, retry
  }
  emit("cas-contended", `release CAS missed ${maxAttempts} time(s) — ${markerDeleted ? "the marker was deleted but the canonical entry is left in place" : "nothing was released"}`);
  return 2;
}

/**
 * CLI main. @param {string[]} argv — process.argv @returns {number} exit code
 */
export function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--admit")) return admitMain(args);
  if (args.includes("--reclaim")) return reclaimMain(args);
  if (args.includes("--release")) return releaseMain(args);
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

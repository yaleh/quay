// @test-group engine
// gap-goal926-ac1037-lease-renewal-liveness — AC-1037 BASE CARRIER.
//   goal: GOAL-926 · criterion: `node --test plugin/test/claim-lease-liveness.test.mjs`
//   AC-1037 expect: "PASS only when live attempts renew the correct owner/generation lease,
//   renewal races are fenced, and reclaim requires both expiration and a verifiable dead/stale
//   owner without treating missing telemetry as liveness."
//
// WHAT THIS FILE MEASURES (and what it does NOT). The production Claim state machine
// (`plugin/scripts/claim-task.ts`) already records, per canonical ledger entry, the claim's
// identity (`admissionToken`, `generation`), its admission time (`admittedAt`), and the liveness
// window (`CLAIM_ADMISSION_GRACE_MS` + the `task/<id>` marker). Worker Driver admission and the
// generation-fenced landing consume that identity (AC-1034/1035/1036), but there is NO renewal
// path yet — `plugin/scripts/worker-driver.ts` states it verbatim ("Settlement / renewal / release
// are AC-1037/1038 and are NOT implemented here"). This carrier pins the BASE RULE that path must
// apply, on the REAL production predicates (never a re-implementation of the state machine):
//
//   · identityMatches / canonicalSnapshotEntries — only the CURRENT (owner token, generation) may
//     renew, and a renewal KEEPS both (it only refreshes `admittedAt`; advancing the generation and
//     rotating the token is reclaim, not renewal);
//   · snapshotRevision + expected-revision CAS — two renewals racing from the same revision are
//     serialized: exactly one applies, the other is CONTENDED (never "last write wins"), and a
//     renewal that loses to a reclaim cannot then renew the superseded identity;
//   · splitLedgerByLiveness — an entry is live iff it has a `task/<id>` marker or a fresh
//     `admittedAt`; an entry with NEITHER is stale, i.e. missing telemetry is not liveness;
//   · parseMarkerIdentity — the marker's recorded identity is what makes a stale owner VERIFIABLE.
//     Reclaim needs BOTH an evidenced expiration (marker older than `--stale-after`, or a
//     marker-less entry whose recorded `admittedAt` is older than the admission grace window) AND
//     a verifiable dead/stale owner; missing telemetry establishes neither, so it authorizes
//     nothing in either direction (it is not liveness and it is not death).
//
// ⛔ Green here certifies the RULE, not that the Worker Driver calls it: the inventory arm below
// takes that reading with a positive control. It does not claim a renewal path exists. The final
// arm binds the rule to the real adapter on the round's ONLY remote — a `mkdtemp` bare repo — and
// never touches a shared/production remote.
//
// NEGATIVE ARMS (AC2 — each one makes THIS file exit 1 with an attributable first assertion line):
//   QUAY_LEASE_RENEWAL_NEGATIVE_ARM=1  — renewal accepts ANY presented identity (wrong
//                                        owner/generation renews).
//   QUAY_LEASE_RECLAIM_NEGATIVE_ARM=1  — reclaim decides on expiration ALONE (no verifiable
//                                        dead/stale owner required).
//   QUAY_LEASE_LIVENESS_NEGATIVE_ARM=1 — missing telemetry (no marker, no `admittedAt`) is read
//                                        as LIVE.
// The default (no injection) run is exit 0 — proven against those three red arms, so green here is
// not a constant.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLAIM_ADMISSION_GRACE_MS,
  canonicalSnapshotEntries,
  identityMatches,
  parseMarkerIdentity,
  snapshotRevision,
  splitLedgerByLiveness,
} from "../scripts/claim-task.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const RENEWAL_ARM = process.env.QUAY_LEASE_RENEWAL_NEGATIVE_ARM === "1";
const RECLAIM_ARM = process.env.QUAY_LEASE_RECLAIM_NEGATIVE_ARM === "1";
const LIVENESS_ARM = process.env.QUAY_LEASE_LIVENESS_NEGATIVE_ARM === "1";

// ── the production predicates, with each defect injected on demand ────────────────────────────
/** Production owner/generation predicate; the renewal arm substitutes "any identity matches". */
const identityHolds = RENEWAL_ARM ? () => true : identityMatches;

/**
 * Liveness judgement. Production is `splitLedgerByLiveness`; the liveness arm substitutes the
 * defect it guards ("no marker and no admittedAt ⇒ still live").
 */
const livenessOf = LIVENESS_ARM
  ? ({ entries, markerIds }) => {
      const canon = canonicalSnapshotEntries(entries);
      const markers = markerIds instanceof Set ? markerIds : new Set(markerIds ?? []);
      return { live: canon, stale: [], markers };
    }
  : splitLedgerByLiveness;

/** A ledger entry (the canonical ownership record) with the fields the rules read. */
function lease(id, { touches = [`plugin/scripts/${id}.ts`], owner = `host:1:${id}000000`, generation = 1, admittedAt } = {}) {
  const entry = { id, touches, admissionToken: owner, generation };
  if (admittedAt !== undefined) entry.admittedAt = admittedAt;
  return entry;
}

// ── the renewal rule (the decision the still-absent Worker Driver renewal path must make) ──────
/**
 * Renewal = CAS of the SAME (id, admissionToken, generation) entry with a fresher `admittedAt`,
 * bound to the revision the renewer read. It NEVER advances the generation and NEVER rotates the
 * token (that is reclaim); it refuses an identity that is not the current one, and it refuses to
 * renew without a generation presented (a token that outlived a reclaim must not renew).
 *
 * @returns {{ok: boolean, verdict: string, entries: Array<object>}}
 */
function renewLeaseEntry(entries, { taskId, identity, now }) {
  const canon = canonicalSnapshotEntries(entries);
  if (!Number.isInteger(identity?.generation)) {
    return { ok: false, verdict: "unverifiable-identity", entries: canon }; // fail closed
  }
  const entry = canon.find((e) => e.id === taskId);
  if (!entry) return { ok: false, verdict: "lease-missing", entries: canon };
  if (!identityHolds(entry, identity)) return { ok: false, verdict: "stale-owner", entries: canon };
  const renewed = canonicalSnapshotEntries(
    canon.map((e) => (e.id === taskId ? { ...e, admittedAt: now } : e)),
  );
  return { ok: true, verdict: "renewed", entries: renewed };
}

/** An in-memory canonical ledger with the remote ref's expected-revision CAS shape. */
function makeLedger(seed = []) {
  let current = {
    revision: seed.length === 0 ? "" : snapshotRevision(seed),
    entries: canonicalSnapshotEntries(seed),
  };
  return {
    read: () => current,
    state: () => current,
    cas: ({ expectedRevision, entries }) => {
      if (expectedRevision !== current.revision) return "contended";
      current = { revision: snapshotRevision(entries), entries: canonicalSnapshotEntries(entries) };
      return "applied";
    },
  };
}

// ── the reclaim rule (expiration AND a verifiable dead/stale owner) ────────────────────────────
/**
 * Reclaim decision. It is allowed only when BOTH hold:
 *   (1) EXPIRATION is evidenced by recorded telemetry — a `task/<id>` marker older than
 *       `staleAfterHours`, or (for a marker-less entry) an `admittedAt` older than the admission
 *       grace window. Absent telemetry evidences nothing: it is neither active nor expired;
 *   (2) the OWNER is verifiably dead/stale — the canonical entry records a usable identity, and
 *       any marker that exists names that SAME identity (a marker naming another generation is an
 *       inconsistent state: the owner cannot be verified, so nothing is taken over).
 * A fresh marker / fresh `admittedAt` is an ACTIVE lease and is refused before either check.
 */
function reclaimVerdict({
  entries,
  taskId,
  markerSubject = null,
  markerAgeHours = null,
  staleAfterHours = 6,
  now,
  graceMs = CLAIM_ADMISSION_GRACE_MS,
}) {
  const canon = canonicalSnapshotEntries(entries);
  const entry = canon.find((e) => e.id === taskId);
  if (!entry) return { allowed: false, verdict: "unclaimed" };

  const markerPresent = markerSubject !== null;
  const markerAge = typeof markerAgeHours === "number" ? markerAgeHours : null;
  const markerIdentity = markerPresent ? parseMarkerIdentity(markerSubject) : null;

  // (1) Expiration / activity, from positive evidence only.
  if (markerPresent) {
    if (markerAge !== null && markerAge < staleAfterHours) return { allowed: false, verdict: "not-expired" };
    if (markerAge === null) return { allowed: false, verdict: "expiry-unverifiable" };
  } else {
    if (typeof entry.admittedAt !== "number") return { allowed: false, verdict: "expiry-unverifiable" };
    if (now - entry.admittedAt <= graceMs) return { allowed: false, verdict: "not-expired" };
  }

  // (2) A verifiable dead/stale owner: recorded identity, consistent with the marker (if any).
  const recordedIdentity =
    typeof entry.admissionToken === "string" &&
    entry.admissionToken.length >= 8 &&
    Number.isInteger(entry.generation) &&
    entry.generation >= 1;
  const markerConsistent =
    !markerPresent ||
    (markerIdentity !== null &&
      markerIdentity.taskId === taskId &&
      markerIdentity.owner === entry.admissionToken &&
      markerIdentity.generation === entry.generation);
  if (!(recordedIdentity && markerConsistent)) {
    return { allowed: false, verdict: "unverifiable-owner" };
  }
  return { allowed: true, verdict: "reclaim" };
}

/** The reclaim arm's defect: "expired ⇒ reclaim" (the verifiability clause removed). */
function reclaimExpiryOnly({
  entries,
  taskId,
  markerSubject = null,
  markerAgeHours = null,
  staleAfterHours = 6,
  now,
  graceMs = CLAIM_ADMISSION_GRACE_MS,
}) {
  const canon = canonicalSnapshotEntries(entries);
  const entry = canon.find((e) => e.id === taskId);
  if (!entry) return { allowed: false, verdict: "unclaimed" };
  const markerPresent = markerSubject !== null;
  const expired = markerPresent
    ? typeof markerAgeHours === "number" && markerAgeHours >= staleAfterHours
    : typeof entry.admittedAt === "number" && now - entry.admittedAt > graceMs;
  return expired ? { allowed: true, verdict: "reclaim" } : { allowed: false, verdict: "not-expired" };
}

const reclaimOf = RECLAIM_ARM ? reclaimExpiryOnly : reclaimVerdict;

const NOW = 1_800_000_000_000;
const OLD = NOW - CLAIM_ADMISSION_GRACE_MS - 60_000; // expired beyond the admission grace window
const FRESH = NOW - 1_000; // inside the grace window

test("AC-1037/a: a live attempt renews the CORRECT owner/generation lease; a wrong owner or generation cannot renew", () => {
  const owner = "host:7:aaaaaaaa";
  const base = [lease("lease-a", { owner, generation: 2, admittedAt: OLD })];
  const current = { owner, generation: 2 };

  // The lease is stale on its recorded time before renewal, and the current owner renews it.
  const before = splitLedgerByLiveness({ entries: base, markerIds: [], now: NOW });
  assert.deepEqual(before.stale.map((e) => e.id), ["lease-a"], "the un-renewed lease is stale (expired admittedAt, no marker)");

  const renewed = renewLeaseEntry(base, { taskId: "lease-a", identity: current, now: NOW });
  assert.equal(renewed.ok, true, "the current owner/generation renews the lease");
  const entry = renewed.entries.find((e) => e.id === "lease-a");
  assert.equal(entry.admissionToken, owner, "a renewal KEEPS the owner token (it does not rotate it)");
  assert.equal(entry.generation, 2, "a renewal KEEPS the generation (only reclaim advances it)");
  assert.equal(entry.admittedAt, NOW, "a renewal refreshes admittedAt");
  const after = splitLedgerByLiveness({ entries: renewed.entries, markerIds: [], now: NOW });
  assert.deepEqual(after.stale, [], "the renewed lease is live again");

  // Wrong generation: the pre-reclaim identity cannot renew (this is the renewal arm's assertion).
  const wrongGeneration = renewLeaseEntry(base, {
    taskId: "lease-a",
    identity: { owner, generation: 1 },
    now: NOW,
  });
  assert.equal(
    wrongGeneration.ok,
    false,
    "QUAY_LEASE_RENEWAL_NEGATIVE_ARM (wrong generation): a renewal carrying the previous generation must be REFUSED",
  );
  assert.equal(wrongGeneration.verdict, "stale-owner", "a wrong generation is a stale owner, not a silent renewal");

  // Wrong owner: a foreign token cannot renew this lease.
  const wrongOwner = renewLeaseEntry(base, {
    taskId: "lease-a",
    identity: { owner: "host:8:bbbbbbbb", generation: 2 },
    now: NOW,
  });
  assert.equal(wrongOwner.ok, false, "QUAY_LEASE_RENEWAL_NEGATIVE_ARM (wrong owner): a foreign token must not renew");
  assert.equal(wrongOwner.verdict, "stale-owner");

  // Fail closed when no generation is presented (a token alone is not a renewal identity).
  const noGeneration = renewLeaseEntry(base, { taskId: "lease-a", identity: { owner }, now: NOW });
  assert.equal(noGeneration.ok, false, "a renewal must PRESENT its generation; a token alone fails closed");
  assert.equal(noGeneration.verdict, "unverifiable-identity");

  // A lease that does not exist cannot be renewed into existence.
  const missing = renewLeaseEntry([], { taskId: "lease-a", identity: current, now: NOW });
  assert.equal(missing.ok, false, "renewal never creates a lease");
  assert.equal(missing.verdict, "lease-missing");
});

test("AC-1037/b: concurrent renewals are fenced by the canonical revision CAS; a renewal racing a reclaim loses", () => {
  const seed = [lease("lease-b", { owner: "host:9:cccccccc", generation: 1, admittedAt: OLD })];
  const led = makeLedger(seed);
  const currentIdentity = { owner: "host:9:cccccccc", generation: 1 };

  // Two live attempts read the SAME canonical revision and each compute a renewal from it.
  const snapshot = led.read();
  const planA = renewLeaseEntry(snapshot.entries, { taskId: "lease-b", identity: currentIdentity, now: NOW });
  const planB = renewLeaseEntry(snapshot.entries, { taskId: "lease-b", identity: currentIdentity, now: NOW + 1 });
  assert.equal(planA.ok && planB.ok, true, "both renewals are individually legal against the revision they read");

  // Exactly ONE applies; the other's expected revision no longer matches ⇒ contended, no overwrite.
  assert.equal(led.cas({ expectedRevision: snapshot.revision, entries: planA.entries }), "applied", "the first renewal applies");
  assert.equal(
    led.cas({ expectedRevision: snapshot.revision, entries: planB.entries }),
    "contended",
    "QUAY_LEASE_RENEWAL_NEGATIVE_ARM (renewal race): a second renewal from the same revision must be CONTENDED, never applied",
  );
  assert.equal(led.state().entries[0].admittedAt, NOW, "the winner's renewal stands; the loser did not overwrite it");

  // A reclaim that lands between a renewal's read and its CAS: the CAS is contended AND the
  // presented identity is superseded, so a re-read + re-evaluate cannot renew either.
  const racingSnapshot = led.read();
  const stalePlan = renewLeaseEntry(racingSnapshot.entries, { taskId: "lease-b", identity: currentIdentity, now: NOW + 2 });
  assert.equal(stalePlan.ok, true, "the pre-reclaim identity can build a renewal plan");

  const reclaimed = [
    { id: "lease-b", touches: ["plugin/scripts/lease-b.ts"], admissionToken: "host:10:dddddddd", generation: 2, admittedAt: NOW + 3 },
  ];
  assert.equal(
    led.cas({ expectedRevision: racingSnapshot.revision, entries: reclaimed }),
    "applied",
    "a reclaim advances the generation and rotates the owner token",
  );
  assert.equal(
    led.cas({ expectedRevision: racingSnapshot.revision, entries: stalePlan.entries }),
    "contended",
    "the late renewal's expected revision is gone — its CAS must be CONTENDED",
  );
  const afterReclaim = renewLeaseEntry(led.state().entries, {
    taskId: "lease-b",
    identity: currentIdentity,
    now: NOW + 4,
  });
  assert.equal(afterReclaim.ok, false, "a renewal re-evaluated after the reclaim sees a stale owner");
  assert.equal(afterReclaim.verdict, "stale-owner", "the pre-reclaim owner cannot renew the reclaimed lease");

  const currentRenewal = renewLeaseEntry(led.state().entries, {
    taskId: "lease-b",
    identity: { owner: "host:10:dddddddd", generation: 2 },
    now: NOW + 5,
  });
  assert.equal(currentRenewal.ok, true, "the CURRENT owner/generation renews the reclaimed lease");
});

test("AC-1037/c: reclaim requires BOTH expiration AND a verifiable dead/stale owner (expiry alone is refused)", () => {
  const owner = "host:11:eeeeeeee";
  const subjectFor = (generation, token = owner) =>
    `quay-claim lease-c generation=${generation} owner=${token} host-x 2026-12-22T00:00:00.000Z`;

  // (1) ACTIVE leases are never reclaimed: a fresh admittedAt, and a fresh marker.
  assert.equal(
    reclaimOf({ entries: [lease("lease-c", { owner, generation: 1, admittedAt: FRESH })], taskId: "lease-c", now: NOW }).verdict,
    "not-expired",
    "a marker-less lease with a fresh admittedAt is active",
  );
  assert.equal(
    reclaimOf({ entries: [lease("lease-c", { owner, generation: 1, admittedAt: OLD })], taskId: "lease-c", markerSubject: subjectFor(1), markerAgeHours: 0.5, now: NOW }).verdict,
    "not-expired",
    "a marker younger than stale-after is an active lease, whatever its admittedAt",
  );

  // (2) EXPIRED + VERIFIABLE owner ⇒ reclaim. Both expiration carriers.
  assert.deepEqual(
    reclaimOf({ entries: [lease("lease-c", { owner, generation: 4, admittedAt: OLD })], taskId: "lease-c", now: NOW }),
    { allowed: true, verdict: "reclaim" },
    "marker-less expiration (admittedAt older than the grace window) + a recorded owner identity ⇒ reclaim",
  );
  const marker = subjectFor(4);
  assert.deepEqual(
    parseMarkerIdentity(marker),
    { taskId: "lease-c", generation: 4, owner },
    "the marker's identity is verifiable (positive control for the marker carrier)",
  );
  assert.deepEqual(
    reclaimOf({ entries: [lease("lease-c", { owner, generation: 4, admittedAt: OLD })], taskId: "lease-c", markerSubject: marker, markerAgeHours: 7, now: NOW }),
    { allowed: true, verdict: "reclaim" },
    "marker older than stale-after + the marker names the canonical identity ⇒ reclaim",
  );

  // (3) EXPIRED but the owner identity is NOT verifiable: expiration alone must NOT authorize a
  //     takeover (this is the reclaim arm's assertion).
  const anonymous = [{ id: "lease-c", touches: ["plugin/scripts/lease-c.ts"], admittedAt: OLD }];
  const unverifiable = reclaimOf({ entries: anonymous, taskId: "lease-c", now: NOW });
  assert.equal(
    unverifiable.allowed,
    false,
    "QUAY_LEASE_RECLAIM_NEGATIVE_ARM (expiry only): an expired lease whose owner is NOT verifiable must NOT be reclaimed",
  );
  assert.equal(unverifiable.verdict, "unverifiable-owner", "the refusal names its reason");

  // (4) Expired, identity recorded, but the marker names a DIFFERENT generation ⇒ inconsistent
  //     state: the owner cannot be verified ⇒ no reclaim. An unparseable marker is the same case.
  const inconsistent = reclaimOf({
    entries: [lease("lease-c", { owner, generation: 4, admittedAt: OLD })],
    taskId: "lease-c",
    markerSubject: subjectFor(3),
    markerAgeHours: 7,
    now: NOW,
  });
  assert.equal(inconsistent.allowed, false, "a marker naming another generation is an unverifiable owner state");
  assert.equal(inconsistent.verdict, "unverifiable-owner");
  const unparseable = reclaimOf({
    entries: [lease("lease-c", { owner, generation: 4, admittedAt: OLD })],
    taskId: "lease-c",
    markerSubject: "not a quay-claim marker",
    markerAgeHours: 7,
    now: NOW,
  });
  assert.equal(unparseable.allowed, false, "an unparseable marker cannot verify an owner");
  assert.equal(unparseable.verdict, "unverifiable-owner");

  // (5) Missing telemetry establishes NEITHER activity NOR expiration: a distinct verdict, never
  //     "not-expired" (that would read absence as liveness) and never a reclaim.
  const noTelemetry = [lease("lease-c", { owner, generation: 1 })];
  const undated = reclaimOf({ entries: noTelemetry, taskId: "lease-c", now: NOW });
  assert.equal(undated.allowed, false, "an entry with no recorded admission time cannot be reclaimed");
  assert.equal(undated.verdict, "expiry-unverifiable", "missing telemetry is a third state: could-not-evaluate");
  const unagedMarker = reclaimOf({
    entries: [lease("lease-c", { owner, generation: 1, admittedAt: OLD })],
    taskId: "lease-c",
    markerSubject: subjectFor(1),
    markerAgeHours: null,
    now: NOW,
  });
  assert.equal(unagedMarker.allowed, false, "a marker whose age cannot be read is not expired evidence");
  assert.equal(unagedMarker.verdict, "expiry-unverifiable");
});

test("AC-1037/d: missing telemetry is NOT liveness (and not evidence of death)", () => {
  // Positive controls first: the two REAL liveness signals are each read as live.
  const marked = [lease("lease-d", { owner: "host:13:gggggggg", generation: 1, admittedAt: OLD })];
  const freshEntry = [lease("lease-d", { owner: "host:13:gggggggg", generation: 1, admittedAt: FRESH })];

  const byMarker = livenessOf({ entries: marked, markerIds: ["lease-d"], now: NOW, graceMs: CLAIM_ADMISSION_GRACE_MS });
  assert.deepEqual(byMarker.live.map((e) => e.id), ["lease-d"], "positive control: an existing marker makes the entry live even with an old admittedAt");
  assert.deepEqual(byMarker.stale, [], "positive control: a marked entry is not stale");

  const byFreshness = livenessOf({ entries: freshEntry, markerIds: [], now: NOW, graceMs: CLAIM_ADMISSION_GRACE_MS });
  assert.deepEqual(byFreshness.live.map((e) => e.id), ["lease-d"], "positive control: a fresh admittedAt inside the grace window is live");

  // The defect this file guards: absence of BOTH signals (missing telemetry) is NOT liveness.
  const missingTelemetry = [lease("lease-d", { owner: "host:13:gggggggg", generation: 1 })];
  const reading = livenessOf({ entries: missingTelemetry, markerIds: [], now: NOW, graceMs: CLAIM_ADMISSION_GRACE_MS });
  assert.deepEqual(
    reading.live,
    [],
    "QUAY_LEASE_LIVENESS_NEGATIVE_ARM (missing telemetry): an entry with NO marker and NO admittedAt must NOT be classified live",
  );
  assert.deepEqual(
    reading.stale.map((e) => e.id),
    ["lease-d"],
    "QUAY_LEASE_LIVENESS_NEGATIVE_ARM (missing telemetry): missing telemetry is STALE, not liveness",
  );

  // And the same missing telemetry is not death evidence either: the reclaim rule refuses.
  assert.equal(
    reclaimOf({ entries: missingTelemetry, taskId: "lease-d", now: NOW }).verdict,
    "expiry-unverifiable",
    "missing telemetry discharges neither liveness nor death",
  );
});

test("AC-1037/e: production-consume inventory — the rule is pinned here; a Claim RENEWAL path is still absent", (t) => {
  const scan = (rel) => {
    const file = join(ROOT, rel);
    if (!existsSync(file)) return null;
    const src = readFileSync(file, "utf8");
    return {
      file: rel,
      admissionToken: /admissionToken/.test(src),
      generation: /generation/.test(src),
      claimRenewalCall: /\brenew(?:Claim|LeaseEntry|TaskLease)\s*\(/.test(src),
      leaseRenewalFn: /\bfunction\s+renew[A-Za-z]*Lease\b|\brenewLease\s*=/.test(src),
    };
  };

  // POSITIVE CONTROL for the identity scanner: it finds the vocabulary where it really lives.
  const producer = scan("plugin/scripts/claim-task.ts");
  assert.ok(producer, "positive control: plugin/scripts/claim-task.ts exists");
  assert.equal(producer.admissionToken && producer.generation, true, "positive control: the scanner finds admissionToken/generation in the producer");

  // POSITIVE CONTROL for the renewal scanner: a real lease-renewal implementation EXISTS elsewhere
  // in the tree, so the zeros below are readings, not a scanner that never matches.
  const renewalElsewhere = scan("plugin/scripts/prepare-admission-check.ts");
  assert.ok(renewalElsewhere, "positive control: plugin/scripts/prepare-admission-check.ts exists");
  assert.equal(renewalElsewhere.leaseRenewalFn, true, "positive control: the renewal scanner finds prepare-admission-check.ts's renewLease");

  // The Claim-identity consumers (AC-1034/1035/1036 landed them); reported, not gated — this
  // carrier certifies the RULE, not their behavior.
  const consumers = [
    "plugin/scripts/worker-driver.ts",
    "plugin/scripts/worker-fan-in.ts",
    "plugin/scripts/fan-in-ff-protocol-check.ts",
    "plugin/scripts/integration-batch-merge.ts",
  ];
  const scanned = consumers.map(scan).filter(Boolean);
  const consuming = scanned.filter((r) => r.admissionToken || r.generation).map((r) => r.file);
  t.diagnostic(`AC-1037 inventory: Claim identity names appear in ${consuming.length}/${scanned.length} Worker Driver / fan-in files`);

  // The BOUNDARY this AC's carrier does not cross: no Claim renewal call exists in those paths
  // yet (worker-driver.ts states it: settlement/renewal/release are AC-1037/1038, not implemented).
  const renewing = scanned.filter((r) => r.claimRenewalCall).map((r) => r.file);
  assert.deepEqual(
    renewing,
    [],
    `no Worker Driver / fan-in path CALLS a Claim renewal yet (found: ${renewing.join(", ")}); this carrier pins the rule, it does not claim the wiring`,
  );
});

// ── the real adapter on the round's ONLY remote: a `mkdtemp` bare repo ────────────────────────
// Everything above is pure. This arm binds the rule to the PRODUCTION adapter: the only remote the
// round touches is a temporary bare repo under `mkdtemp` (never a shared or production remote), and
// the real `--admit` / `--reclaim` / `--release` verbs run against it. It anchors three of the
// faces to observed behavior: a fresh claim is LIVE (marker present) and therefore not reclaimable
// ("not stale"), a WRONG identity cannot release, and the RIGHT identity can.
test("AC-1037/f: the round's only remote is a mkdtemp bare repo; the real adapter's reclaim/release follow liveness + identity", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ac1037-lease-remote-"));
  try {
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, ".gitconfig"), "[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n", "utf8");
    const env = {
      ...process.env,
      HOME: home,
      GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
      GIT_CONFIG_SYSTEM: "/dev/null",
      XDG_CONFIG_HOME: join(home, ".config"),
    };
    const git = (cwd, ...args) => {
      const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env });
      return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
    };

    const shared = join(root, "shared.git");
    const work = join(root, "work");
    assert.equal(git(root, "init", "-q", "--bare", shared).status, 0, "the bare remote is created under mkdtemp");
    assert.equal(git(root, "clone", "-q", shared, work).status, 0);
    git(work, "config", "user.name", "ac1037");
    git(work, "config", "user.email", "ac1037@example.invalid");
    mkdirSync(join(work, "tasks"), { recursive: true });
    writeFileSync(
      join(work, "tasks", "lease-f.md"),
      "---\nid: lease-f\nstatus: ready\n---\n\n## Touches\n\n- plugin/test/claim-lease-liveness.test.mjs\n",
      "utf8",
    );
    assert.equal(git(work, "add", "-A").status, 0);
    assert.equal(git(work, "commit", "-q", "-m", "seed lease-f").status, 0);
    assert.equal(git(work, "push", "-q", "origin", "HEAD:master").status, 0);

    // AC3 reading: the ONLY remote in play is the mkdtemp bare repo — not a shared/production remote.
    const originUrl = git(work, "config", "--get", "remote.origin.url");
    assert.equal(originUrl.status, 0, "the work clone has exactly one origin — the temp bare repo");
    const remoteUrl = originUrl.stdout.trim();
    t.diagnostic(`AC-1037 remote.origin.url = ${remoteUrl}`);
    assert.ok(remoteUrl.startsWith(root), `the only remote is the mkdtemp bare repo (got ${remoteUrl})`);

    const claimTs = join(ROOT, "plugin", "scripts", "claim-task.ts");
    const claim = (...args) => {
      const r = spawnSync("node", ["--experimental-strip-types", claimTs, ...args], { encoding: "utf8", env });
      return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
    };
    const markerRef = "refs/heads/task/lease-f";

    // ADMIT: the real adapter records the identity and publishes the marker.
    const admitted = claim("--admit", "--task", join(work, "tasks", "lease-f.md"), "--root", work, "--remote", shared, "--json");
    assert.equal(admitted.status, 0, `admit must succeed on the temp remote: ${admitted.stdout}${admitted.stderr}`);
    const receipt = JSON.parse(admitted.stdout.slice(admitted.stdout.indexOf("{")));
    assert.equal(receipt.admitted, true, "the admission is recorded");
    assert.equal(receipt.generation, 1, "the first admission is generation 1");
    assert.ok(typeof receipt.owner === "string" && receipt.owner.length >= 8, "the admission returns a usable owner identity");
    assert.match(git(work, "ls-remote", "--heads", shared, markerRef).stdout, /refs\/heads\/task\/lease-f/, "the marker exists ⇒ the claim is LIVE");

    // LIVENESS ≈ not reclaimable: the fresh marker is not stale, so reclaim refuses (it does NOT
    // read "the owner has no recent telemetry" as permission to take over).
    const freshReclaim = claim("--reclaim", "--task", "lease-f", "--root", work, "--remote", shared);
    assert.notEqual(freshReclaim.status, 0, "a fresh, live claim must not be reclaimed");
    assert.match(freshReclaim.stdout, /not stale|reclaim-refused/i, "the refusal names staleness as the missing condition");

    // WRONG identity cannot release (the superseded/stale owner touches nothing).
    const wrongRelease = claim("--release", "--task", "lease-f", "--root", work, "--remote", shared, "--owner", "host:99:zzzzzzzz", "--generation", "1");
    assert.notEqual(wrongRelease.status, 0, "a foreign owner must not release the claim");
    assert.match(wrongRelease.stdout, /stale-owner/, "the refusal names the stale owner");
    assert.match(git(work, "ls-remote", "--heads", shared, markerRef).stdout, /refs\/heads\/task\/lease-f/, "the marker survives the refused release");

    // RIGHT identity releases it; the marker (the liveness signal) disappears.
    const release = claim("--release", "--task", "lease-f", "--root", work, "--remote", shared, "--owner", receipt.owner, "--generation", String(receipt.generation));
    assert.equal(release.status, 0, `the current owner must release: ${release.stdout}${release.stderr}`);
    assert.match(release.stdout, /released/);
    assert.equal(git(work, "ls-remote", "--heads", shared, markerRef).stdout.trim(), "", "the release deletes the marker ⇒ the claim is no longer live");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

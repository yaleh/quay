// @test-group engine
// driver-anchor-start-lock.test.mjs — the ATOMIC half of the "one anchor per root" invariant
// (tasks/gap-anchor-polling-git-fork-storm AC4).
//
// THE DEFECT THIS PINS: the pre-existing double-dispatch guard reads `.quay/anchor.pid` and then
// writes it. That is a read-then-write window, so two anchors launched at the same instant both see
// "no incumbent" and BOTH START — the finding measured two anchors on one root on the live host, and
// nothing in any reading said so (硬规则 3b: 静默共存 is the forbidden shape).
// `plugin/test/driver-anchor-stop.test.mjs` already covers the SEQUENTIAL case (the second anchor
// starts after the first has published `anchor.pid` and refuses, naming the incumbent). This file
// covers the case that guard structurally cannot: BOTH claim at the same time.
//
// Run: scripts/test.sh plugin/test/driver-anchor-start-lock.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { claimAnchorStartLock, releaseAnchorStartLock, anchorStartLockFile } from "../scripts/driver-anchor.ts";

function makeRoot(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-lock-${tag}-`));
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  return dir;
}

const alive = () => true;
const dead = () => false;

test("AC4 — two anchors racing for the SAME root: exactly one wins, the other is REFUSED BY NAME", (t) => {
  const root = makeRoot("dup");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const first = claimAnchorStartLock(root, 11111, alive);
  assert.equal(first.ok, true, "the first claim wins");

  // The second starter is a DIFFERENT live process pointing at the same root.
  const second = claimAnchorStartLock(root, 22222, alive);
  assert.equal(second.ok, false, "the second anchor must NOT be allowed to start (⛔ 静默共存)");
  assert.equal(second.reason, "held");
  assert.equal(second.holder, 11111, "the refusal NAMES the incumbent pid — a named conflict, not a boolean");
  console.log(`  AC4: first claim ok, second refused with holder=pid ${second.holder} (${second.reason})`);
});

test("AC4 — a STALE lock (dead holder) is stolen, so a crashed starter can never wedge a restart", (t) => {
  const root = makeRoot("stale");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(claimAnchorStartLock(root, 33333, alive).ok, true, "an anchor claims the root");
  // Its holder dies without releasing (crash / SIGKILL).
  const next = claimAnchorStartLock(root, 44444, dead);
  assert.equal(next.ok, true, "the dead holder's lock is stolen — a crash must not wedge every later start");
  assert.equal(fs.readFileSync(anchorStartLockFile(root), "utf8").trim(), "44444", "the new holder is recorded");
});

test("AC4 — release only by the holder (a stolen-by-someone-else claim must not be undone)", (t) => {
  const root = makeRoot("release");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(claimAnchorStartLock(root, 55555, alive).ok, true);
  releaseAnchorStartLock(root, 66666); // NOT the holder
  assert.equal(fs.existsSync(anchorStartLockFile(root)), true, "a non-holder's release is a no-op");
  releaseAnchorStartLock(root, 55555); // the holder
  assert.equal(fs.existsSync(anchorStartLockFile(root)), false, "the holder's release frees the root");
  assert.equal(claimAnchorStartLock(root, 77777, alive).ok, true, "the freed root is claimable again");
});

// ── gap-meta-claimanchorstartlock ───────────────────────────────────────────────────────────────
// THE DEFECT THESE PIN (live host, 2026-12-29): a deader-than-dead start lock wedged EVERY kind for
// 2h50m. `drivers.meta` read running=false staleSecs=13062 while promotion/worker read 12-60s, and
// `.quay/anchor.log` shows the previous anchor gone with `NO exit record` and then every replacement
// start logging `another anchor is racing for this root (lock .quay/anchor-start.lock, me=<pid>) —
// REFUSING to start`, which is emitted only for `reason === "contended"`. Two mechanisms produced it:
//   ① `open(wx)` + `write(<pid>)` is not atomic ⇒ a concurrent starter reads an EMPTY file, calls it
//      "no holder", and `rm`s the winner's lock — every starter in a storm did it to every other one;
//   ② "steal once, then refuse as contended" is a livelock under N simultaneous starters: each clear
//      is immediately followed by someone else's create, so the single retry loses and the answer
//      looks exactly like "a live anchor is running" while nobody is (硬规则 3b).
// The interleaving below is DETERMINISTIC, not a scheduler race: the other starters are run inside the
// `isAlive` callback, which is precisely the window where a real storm's starters interleave (the
// claim has read the dead holder and not yet cleared it). That seam is the reason this case is a
// reliable negative control — under the old implementation it fails EVERY run, not once in a while.

const DEAD_HOLDER = 11111;

test("stale-lock contention — N concurrent starters against a DEAD holder's lock: exactly one claims, none is told contended, the lock names the winner", (t) => {
  const root = makeRoot("storm");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // The stale lock a SIGKILLed starter leaves: recorded holder pid is dead.
  fs.writeFileSync(anchorStartLockFile(root), `${DEAD_HOLDER}\n`, "utf8");

  const FIRST = 20001;
  const OTHERS = [20002, 20003, 20004, 20005, 20006, 20007, 20008];
  const results = [];
  let inFlight = false;
  // Every pid but the recorded holder is a LIVE concurrent starter.
  const isAlive = (pid) => {
    if (pid !== DEAD_HOLDER) return true;
    if (!inFlight) {
      inFlight = true;
      try {
        for (const other of OTHERS) results.push({ pid: other, ...claimAnchorStartLock(root, other, isAlive) });
      } finally {
        inFlight = false;
      }
    }
    return false; // the recorded holder really is dead
  };

  results.push({ pid: FIRST, ...claimAnchorStartLock(root, FIRST, isAlive) });
  console.log(`  storm: ${results.length} starters → ${results.map((r) => `${r.pid}:${r.ok ? "ok" : r.reason}`).join(", ")}`);

  const winners = results.filter((r) => r.ok);
  assert.equal(
    winners.length, 1,
    `exactly ONE starter may claim a dead holder's lock — got ${winners.length} (${winners.map((w) => w.pid).join(",")}): ` +
    "two claimants = two anchors double-dispatching on one root (硬规则 3b 的静默共存)",
  );
  const winner = winners[0];

  const contended = results.filter((r) => r.reason === "contended");
  assert.deepEqual(
    contended.map((r) => r.pid), [],
    "no starter may be refused as `contended` — that is the 2026-12-29 wedge: it reads exactly like " +
    "'a live anchor is running' while nobody is. A loser must name a LIVE holder (`held` + pid)",
  );
  for (const loser of results.filter((r) => !r.ok)) {
    assert.equal(loser.reason, "held", `starter ${loser.pid} must be refused BY NAME, got reason=${loser.reason}`);
    assert.equal(loser.holder, winner.pid, `starter ${loser.pid} must name the WINNER (${winner.pid}), got ${loser.holder}`);
  }

  assert.equal(
    fs.readFileSync(anchorStartLockFile(root), "utf8").trim(), String(winner.pid),
    "the lock file must record the WINNER's pid — the whole point of the claim",
  );
  // The protocol writes its pid into a private temp file first (link(2)); no litter may survive.
  const leftovers = fs.readdirSync(path.join(root, ".quay")).filter((n) => n.startsWith("anchor-start.lock."));
  assert.deepEqual(leftovers, [], `temp/tombstone files must not outlive a claim, found: ${leftovers.join(", ")}`);
  console.log(`  storm: winner=${winner.pid}, ${results.length - 1} losers named it, lock=${winner.pid}, leftovers=0`);
});

test("stale-lock contention — a zero-length leftover (SIGKILLed between create and write) is stolen, not a wedge", (t) => {
  const root = makeRoot("torn");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.writeFileSync(anchorStartLockFile(root), "", "utf8"); // the exact torn state ① produced
  const claim = claimAnchorStartLock(root, 31313, (pid) => pid !== DEAD_HOLDER);
  assert.equal(claim.ok, true, "a lock with no readable pid must not wedge the restart — there is no live holder to respect");
  assert.equal(fs.readFileSync(anchorStartLockFile(root), "utf8").trim(), "31313");
  const second = claimAnchorStartLock(root, 32323, (pid) => pid !== DEAD_HOLDER);
  assert.equal(second.ok, false, "and once stolen it is an ordinary held lock");
  assert.equal(second.reason, "held");
  assert.equal(second.holder, 31313);
});

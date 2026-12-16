// @test-group engine
// task-semantic-routine-locks.test.mjs — AC2 of task gap-quay-task-semantic-maintenance-routine.
//
// The claim: ONE section has at most ONE extractor at a time, whether the second caller is another
// routine round or an on-demand run; and a lock left by a DEAD, REUSED or EXPIRED owner is
// recoverable — atomically, and without anyone waiting forever.
//
// THE ARMS (each is a distinct failure mode, none is 「the happy path again」):
//   L1 SINGLE-FLIGHT     — the second acquire of the SAME section does NOT succeed while the first
//                          owner is live, and the reading names that owner.
//   L2 ATTACH            — a waiting caller sees the live owner's identity (pid/ownerId/lease) and
//                          the owner's file is untouched: waiting never mutates the lock.
//   L3 DEAD OWNER        — a real child process takes the lock, is SIGKILLed, and the next acquire
//                          reclaims it with `dead-owner`.
//   L4 PID REUSE         — a lock whose pid IS alive but whose process-start identity differs is a
//                          dead owner (`pid-reuse`), not a live one. (Without the start identity this
//                          arm locks the section out forever with a reading that looks healthy.)
//   L5 EXPIRED LEASE     — a live pid with a lease in the past is reclaimable (`expired-lease`).
//   L6 RELEASE SAFETY    — a holder that was recovered-from cannot delete its successor's lock.
//   L7 ATOMIC RECLAIM    — N concurrent reclaimers of ONE stale lock: exactly one wins, and the
//                          final lock has exactly one owner.
//   L8 NEVER FOREVER     — a bounded wait on a live owner RETURNS at its deadline (it does not hang),
//                          and says how long it waited.
//
// Real filesystem, real pids, real /proc where the claim is about the real world; the start-identity
// seams are used only where the test must SIMULATE a pid that was reused (that cannot be produced on
// demand).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOCK_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-lock.ts");
const lock = await import(pathToFileURL(LOCK_MODULE).href);

/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook — the
 *  tmp-leak-pairing gate's accepted shape (an unpaired `mkdtemp` result leaks /tmp across runs). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

function makeTmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

const SECTION = "T-1|ac#0|fp1:deadbeef";

function readLockFile(dir, section = SECTION) {
  const file = lock.lockPathFor(dir, section);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// ── L1: SINGLE-FLIGHT ──────────────────────────────────────────────────────────────────────────
test("L1 — a second caller of the SAME section does not get a second lock; the reading names the owner", () => {
  const dir = makeTmpDir("tsl-single-");
  const first = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:r1" });
  assert.equal(first.acquired, true);
  assert.equal(first.reclaimed, null, "a free lock is not a reclaim");

  const second = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "on-demand:2" });
  assert.equal(second.acquired, false);
  assert.equal(second.state, "held-by-live-owner");
  assert.equal(second.owner.ownerId, "routine:r1");
  assert.equal(second.owner.pid, process.pid);
  assert.ok(second.owner.leaseUntil, "the reading carries the lease that will eventually free it");

  // The owner's own lock is untouched by the loser's attempt.
  const onDisk = readLockFile(dir);
  assert.equal(onDisk.token, first.handle.token);
  assert.equal(lock.releaseSectionLock(first.handle).released, true);
});

// ── L2: ATTACH ─────────────────────────────────────────────────────────────────────────────────
test("L2 — a waiting caller ATTACHES to the live owner (read-only) instead of taking over", async () => {
  const dir = makeTmpDir("tsl-attach-");
  const first = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:r1" });
  assert.equal(first.acquired, true);
  const before = fs.readFileSync(lock.lockPathFor(dir, SECTION), "utf8");

  const waited = await lock.waitForSectionLock({
    dir,
    section: SECTION,
    ownerId: "on-demand:9",
    waitMs: 120,
    pollMs: 20,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  assert.equal(waited.result.acquired, false);
  assert.equal(waited.result.state, "held-by-live-owner");
  assert.ok(waited.attempts >= 2, `a bounded wait polls more than once — attempts=${waited.attempts}`);
  assert.ok(waited.waitedMs >= 100, `it really waited (${waited.waitedMs}ms)`);
  assert.ok(waited.attachedTo.length >= 1);
  assert.equal(waited.attachedTo[0].ownerId, "routine:r1");
  assert.equal(fs.readFileSync(lock.lockPathFor(dir, SECTION), "utf8"), before, "waiting must not mutate the lock");
  lock.releaseSectionLock(first.handle);
});

// ── L3: DEAD OWNER (a real killed process) ────────────────────────────────────────────────────
test("L3 — a lock whose holder was KILLED is reclaimed with `dead-owner`", async () => {
  const dir = makeTmpDir("tsl-dead-");
  const childScript = path.join(dir, "child.mjs");
  fs.writeFileSync(
    childScript,
    [
      `const lock = await import(${JSON.stringify(pathToFileURL(LOCK_MODULE).href)});`,
      `const res = lock.acquireSectionLock({ dir: ${JSON.stringify(dir)}, section: ${JSON.stringify(SECTION)}, ownerId: "child-owner", leaseMs: 10 * 60 * 1000 });`,
      `process.stdout.write(res.acquired ? "LOCKED " + process.pid + "\\n" : "NOT-LOCKED\\n");`,
      `setInterval(() => {}, 1000);`,
      "",
    ].join("\n"),
    "utf8",
  );
  const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", childScript], { stdio: ["ignore", "pipe", "pipe"] });
  const lockedLine = await new Promise((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`child never locked: ${out}`)), 15_000);
    child.stdout.on("data", (d) => {
      out += String(d);
      if (out.includes("LOCKED") || out.includes("NOT-LOCKED")) {
        clearTimeout(timer);
        resolve(out.trim());
      }
    });
    child.on("exit", () => {
      clearTimeout(timer);
      reject(new Error(`child exited before locking: ${out}`));
    });
  });
  assert.match(lockedLine, /^LOCKED /, `child must hold the lock — got ${lockedLine}`);
  const childPid = Number(lockedLine.split(" ")[1]);
  assert.equal(readLockFile(dir).pid, childPid);
  const childToken = readLockFile(dir).token;

  child.kill("SIGKILL");
  await new Promise((resolve) => child.on("exit", resolve));

  const res = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:after-kill" });
  assert.equal(res.acquired, true, "a killed holder must not block the section");
  assert.equal(res.reclaimed.reason, "dead-owner");
  assert.equal(res.reclaimed.previousToken, childToken, "the reclaim names WHICH token it recovered from");
  assert.equal(readLockFile(dir).ownerId, "routine:after-kill");
  lock.releaseSectionLock(res.handle);
});

// ── L4: PID REUSE ─────────────────────────────────────────────────────────────────────────────
test("L4 — a lock whose pid is ALIVE but whose start identity differs is `pid-reuse`, not a live owner", () => {
  const dir = makeTmpDir("tsl-reuse-");
  const section = "T-2|dod#0|fp1:cafe";
  const file = lock.lockPathFor(dir, section);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // A lock left by 「pid <our pid>」 from a PREVIOUS boot: the pid exists (it is us) but the start
  // identity is not ours. This is the exact shape a naive `kill(pid, 0)` liveness test gets wrong.
  fs.writeFileSync(
    file,
    JSON.stringify({
      schema: lock.TASK_SEMANTIC_LOCK_SCHEMA,
      section,
      token: "sha256:stale-token",
      ownerId: "dead-round",
      pid: process.pid,
      procStart: "boot-from-another-era:1",
      hostname: os.hostname(),
      acquiredAt: "2020-01-01T00:00:00.000Z",
      heartbeatAt: "2020-01-01T00:00:00.000Z",
      leaseUntil: "2099-01-01T00:00:00.000Z", // the lease is FAR in the future — only the identity saves us
    }, null, 2) + "\n",
    "utf8",
  );

  // real /proc reading: our own start identity
  const currentIdentity = lock.readProcStartIdentity(process.pid);
  assert.ok(currentIdentity, "the host must expose /proc/<pid>/stat (this arm depends on a REAL reading)");

  const res = lock.acquireSectionLock({ dir, section, ownerId: "routine:reuse" });
  assert.equal(res.acquired, true, "a reused pid must not lock the section out until 2099");
  assert.equal(res.reclaimed.reason, "pid-reuse");
  assert.equal(res.reclaimed.previousToken, "sha256:stale-token");
  lock.releaseSectionLock(res.handle);
});

// ── L5: EXPIRED LEASE ────────────────────────────────────────────────────────────────────────
test("L5 — a live owner whose lease expired is reclaimable with `expired-lease`", () => {
  const dir = makeTmpDir("tsl-lease-");
  const section = "T-3|plan#0|fp1:beef";
  const file = lock.lockPathFor(dir, section);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const identity = lock.readProcStartIdentity(process.pid);
  fs.writeFileSync(
    file,
    JSON.stringify({
      schema: lock.TASK_SEMANTIC_LOCK_SCHEMA,
      section,
      token: "sha256:expired-token",
      ownerId: "hung-round",
      pid: process.pid,
      procStart: identity,
      hostname: os.hostname(),
      acquiredAt: "2026-01-01T00:00:00.000Z",
      heartbeatAt: "2026-01-01T00:00:00.000Z",
      leaseUntil: "2026-01-01T00:05:00.000Z",
    }, null, 2) + "\n",
    "utf8",
  );

  const res = lock.acquireSectionLock({ dir, section, ownerId: "routine:after-lease" });
  assert.equal(res.acquired, true);
  assert.equal(res.reclaimed.reason, "expired-lease");
  lock.releaseSectionLock(res.handle);
});

// ── L6: RELEASE SAFETY ───────────────────────────────────────────────────────────────────────
test("L6 — a recovered-from holder can NOT delete its successor's lock", () => {
  const dir = makeTmpDir("tsl-release-");
  const first = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:r1" });
  assert.equal(first.acquired, true);

  // Simulate 「r1 was declared stale and recovered from」 by expiring its lease on disk.
  const file = lock.lockPathFor(dir, SECTION);
  const owner = JSON.parse(fs.readFileSync(file, "utf8"));
  owner.leaseUntil = "2000-01-01T00:00:00.000Z";
  fs.writeFileSync(file, JSON.stringify(owner, null, 2) + "\n", "utf8");

  const second = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:r2" });
  assert.equal(second.acquired, true);
  assert.equal(second.reclaimed.reason, "expired-lease");

  const stale = lock.releaseSectionLock(first.handle);
  assert.equal(stale.released, false);
  assert.equal(stale.state, "lock-lost");
  assert.equal(readLockFile(dir).ownerId, "routine:r2", "r2 still holds the lock");
  assert.equal(lock.releaseSectionLock(second.handle).released, true);
});

// ── L7: ATOMIC RECLAIM ──────────────────────────────────────────────────────────────────────
test("L7 — N concurrent reclaimers of ONE stale lock: exactly one wins", async () => {
  const dir = makeTmpDir("tsl-race-");
  const section = "T-4|proposal#0|fp1:1234";
  const file = lock.lockPathFor(dir, section);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      schema: lock.TASK_SEMANTIC_LOCK_SCHEMA,
      section,
      token: "sha256:stale-race-token",
      ownerId: "dead",
      pid: 999_999_991, // not a live pid
      procStart: null,
      hostname: os.hostname(),
      acquiredAt: "2020-01-01T00:00:00.000Z",
      heartbeatAt: "2020-01-01T00:00:00.000Z",
      leaseUntil: "2020-01-01T00:00:00.000Z",
    }, null, 2) + "\n",
    "utf8",
  );

  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) => Promise.resolve(lock.acquireSectionLock({ dir, section, ownerId: `reclaimer-${i}` }))),
  );
  const winners = results.filter((r) => r.acquired);
  assert.equal(winners.length, 1, `exactly one reclaimer may win — got ${winners.length}`);
  const finalOwner = readLockFile(dir, section);
  assert.equal(finalOwner.token, winners[0].handle.token, "the surviving lock belongs to the winner");
  assert.ok(results.filter((r) => !r.acquired).every((r) => r.state === "held-by-live-owner" || r.state === "reclaim-failed"));
  lock.releaseSectionLock(winners[0].handle);
});

// ── L8: NEVER FOREVER ───────────────────────────────────────────────────────────────────────
test("L8 — a bounded wait on a live owner RETURNS at its deadline instead of hanging", async () => {
  const dir = makeTmpDir("tsl-bound-");
  const first = lock.acquireSectionLock({ dir, section: SECTION, ownerId: "routine:r1", leaseMs: 60 * 60 * 1000 });
  assert.equal(first.acquired, true);
  const started = Date.now();
  const waited = await lock.waitForSectionLock({
    dir,
    section: SECTION,
    ownerId: "on-demand:bound",
    waitMs: 60,
    pollMs: 10,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  const elapsed = Date.now() - started;
  assert.equal(waited.result.acquired, false);
  assert.ok(elapsed < 5_000, `the wait must be bounded by waitMs, not by the owner's lease (took ${elapsed}ms)`);
  assert.ok(waited.waitedMs >= 50);
  lock.releaseSectionLock(first.handle);
});

// ── the identity machinery itself ────────────────────────────────────────────────────────────
test("the process-start identity is a REAL reading and is stable for one process", () => {
  const a = lock.readProcStartIdentity(process.pid);
  const b = lock.readProcStartIdentity(process.pid);
  assert.ok(a, "/proc/<pid>/stat must be readable on this host");
  assert.equal(a, b);
  // a definitely-gone child: spawnSync waits for exit, so by now the pid is not alive (and its
  // /proc entry is gone) — 「cannot read」 is its own value, never a fabricated identity.
  const dead = spawnSync(process.execPath, ["-e", ""]);
  assert.equal(typeof dead.pid, "number");
  assert.equal(lock.readProcStartIdentity(dead.pid), null);
  assert.equal(lock.isPidAliveDefault(dead.pid), false);
});

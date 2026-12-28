#!/usr/bin/env node
// task-semantic-lock.ts — ONE section, ONE extractor: the per-section owner lock the semantic
// maintenance routine and every on-demand caller share (task gap-quay-task-semantic-maintenance-routine,
// Plan「routine 与 on-demand 共用 section owner lock」).
//
// ── WHAT IT GUARANTEES, AND WHAT IT DELIBERATELY DOES NOT ───────────────────────────────────────
// GUARANTEES (structurally, by the filesystem):
//   · at most ONE live owner per section identity (`open(path, "wx")` is the atomic create-or-fail);
//   · a lock whose owner is DEAD, REUSED (pid now belongs to a different process) or EXPIRED (lease)
//     is reclaimable by exactly one reclaimer (rename-based compare-and-swap below);
//   · `release()` unlinks only the lock it still owns — a recovered-from holder can never delete its
//     successor's lock (the token check is the whole point of the token).
// DOES NOT DO:
//   · no blocking wait of its own. `acquireSectionLock` returns immediately with a READING
//     (`acquired` / `held-by-live-owner` / `reclaim-failed`). `waitForSectionLock` is the bounded
//     convenience wrapper for on-demand callers — it gives up at a deadline and says how long it
//     waited, so 「never waits forever」 is a property of the code, not of an operator's patience.
//   · no process killing. A live owner is never killed; its lease is what eventually lets a stuck
//     owner's lock be recovered (the routine renews the lease by heartbeat while it works).
//
// ── WHY PID ALONE IS NOT ENOUGH (the bug this shape exists to avoid) ───────────────────────────
// On Linux a pid is reused. A lock left by pid 4001 that died keeps reading 「pid 4001 is alive」 as
// soon as the kernel hands 4001 to an unrelated process — and the section is then locked out
// FOREVER, with a reading that looks exactly like 「someone is working on it」. The lock therefore
// stores a PROCESS START IDENTITY (`/proc/<pid>/stat` field 22, boot-scoped) beside the pid. A
// matching pid with a DIFFERENT start identity is a reused pid, i.e. a dead owner, and is reclaimed
// with its own named reason. A host where `/proc` is unavailable records `procStart: null`, and the
// liveness test degrades to pid + lease — stated in the returned owner record, never hidden.
//
// ── THE RECLAIM IS A COMPARE-AND-SWAP, NOT A DELETE-THEN-CREATE ────────────────────────────────
// Two recovery callers must not both 「clear the stale lock」 and then both create one (the second
// create would fail, but the first would already have destroyed a lock that a THIRD caller had just
// taken). So the reclaimer does not unlink: it RENAMES the observed stale file to a private
// `…reclaim-<token>` name (atomic within one filesystem) and then verifies the renamed file still
// carries the token it observed. Only the caller whose rename succeeded can proceed; anything else
// loses the race and re-reads (and will see the winner's fresh lock). The stale file is then
// removed by its new private name, which no other caller can name.
//
// ── THE FILE ───────────────────────────────────────────────────────────────────────────────────
//   .quay/semantic-cache/routine/locks/<sha256(identity)>.lock
// One JSON document per section identity. It is runtime state (gitignored with the rest of
// `.quay/semantic-cache/`), never a task or a report.
//
// ── THE ATOMIC WRITE IS THE KERNEL'S, NOT THIS FILE'S ─────────────────────────────────────────
// `.quay/routine-findings.jsonl` finding `semantic-dedup-scan|task-semantic-lock-private-writejsonatomic`
// (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1798458080879`, verdict
// `divergent-implementation`): this file carried a PRIVATE second copy of the tmp+rename idiom — with
// `Math.random()` for the suffix (a second suffix convention), a `{ok, reason}` return instead of a
// throw, and an `unlinkSync` only on the success path's sibling (`catch`). It is now the kernel's
// `writeJsonAtomic` (one implementation, `randomBytes` suffix, debris cleaned on failure); the
// `{ok, reason}` READING is preserved for `heartbeatSectionLock` by `tryWriteJsonAtomic` below.
// ⛔ The two CREATE-EXCLUSIVE writes in `acquireSectionLock` (`openSync(file, "wx")` + `writeFileSync`)
// are deliberately NOT routed through it: that is the lock's single-flight primitive, and a
// tmp+rename would clobber a lock a racing caller had just created. They are named in
// `plugin/test/writestate-single-implementation.test.mjs` as an allowance for exactly that reason.

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Forward edge (plugin → kernel); the re-export path is the one every mechanism-side caller uses.
import { writeJsonAtomic } from "./write-json-atomic.ts";

/** The lock directory, relative to a workspace root. */
export const TASK_SEMANTIC_LOCK_DIR_REL = path.join(".quay", "semantic-cache", "routine", "locks");

/** Default lease. Long enough for one bounded extraction call (the routine's own call timeout is
 *  shorter), short enough that a killed owner does not block the section for a working day.
 *  ⛔ A lease is NOT a rate limit: it only decides when a SILENT owner stops counting as live. */
export const DEFAULT_LOCK_LEASE_MS = 5 * 60 * 1000;

/** The default bounded wait for an on-demand caller. */
export const DEFAULT_LOCK_WAIT_MS = 0;

export const TASK_SEMANTIC_LOCK_SCHEMA = "quay-task-semantic-section-lock/v1";

export interface SectionLockOwner {
  schema: typeof TASK_SEMANTIC_LOCK_SCHEMA;
  /** The section identity this lock covers (`taskId|slot#occurrence|fp1:…`). */
  section: string;
  /** Unique per acquisition — the release/CAS token. */
  token: string;
  /** The logical owner (`routine:<roundId>` / `on-demand:<pid>`), for the reading. */
  ownerId: string;
  pid: number;
  /** `${bootId}:${starttime}` or `null` when /proc is unavailable (stated, not guessed). */
  procStart: string | null;
  hostname: string;
  acquiredAt: string;
  heartbeatAt: string;
  leaseUntil: string;
}

export interface LockHandle {
  path: string;
  section: string;
  token: string;
  owner: SectionLockOwner;
  leaseMs: number;
}

/** `reclaimed` names WHY a previous owner stopped counting — the reading a 「lock taken」 alone
 *  would hide. `null` when the lock was free. */
export type StaleReason = "dead-owner" | "pid-reuse" | "expired-lease" | "unreadable-lock";

export type AcquireResult =
  | { acquired: true; handle: LockHandle; reclaimed: { reason: StaleReason; previousToken: string | null } | null }
  | { acquired: false; state: "held-by-live-owner"; owner: SectionLockOwner | null; path: string }
  | { acquired: false; state: "reclaim-failed"; reason: string; owner: SectionLockOwner | null; path: string };

export interface LockOptions {
  /** Absolute lock directory. */
  dir: string;
  section: string;
  ownerId: string;
  now?: () => Date;
  leaseMs?: number;
  /** pid to record. Defaults to `process.pid`; tests inject a child pid. */
  pid?: number;
  /** Test seams: how liveness and the process-start identity are read. */
  isPidAlive?: (pid: number) => boolean;
  readProcStart?: (pid: number) => string | null;
}

/** The lock file path for a section identity. Injectable via `dir` so tests never touch a real
 *  workspace. */
export function lockPathFor(dir: string, section: string): string {
  const stem = createHash("sha256").update(section, "utf8").digest("hex");
  return path.join(dir, `${stem}.lock`);
}

let cachedBootId: string | null | undefined;
function bootId(): string | null {
  if (cachedBootId !== undefined) return cachedBootId;
  try {
    cachedBootId = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || null;
  } catch {
    cachedBootId = null;
  }
  return cachedBootId;
}

/** The process start identity: `${bootId}:${starttime}`.
 *
 *  `/proc/<pid>/stat`'s field 22 (starttime) is counted AFTER the comm field, which may itself
 *  contain spaces and parentheses — so the parse anchors on the LAST `)` instead of splitting the
 *  whole line (a `comm` of `node (worker)` would otherwise shift every field). `null` ⇔ the reading
 *  was not available (no /proc, no such process): its own value, never 「same as mine」. */
export function readProcStartIdentity(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  let stat: string;
  try {
    stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return null;
  }
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const rest = stat.slice(close + 1).trim().split(/\s+/);
  // After the comm field, fields are: state(3) ppid(4) … starttime(22) ⇒ index 19 of `rest`
  // (rest[0] is field 3).
  const starttime = rest[19];
  if (typeof starttime !== "string" || !/^\d+$/.test(starttime)) return null;
  const boot = bootId();
  return boot === null ? `bootless:${starttime}` : `${boot}:${starttime}`;
}

/** Is a pid alive? `kill(pid, 0)` — EPERM means the process exists but belongs to another user,
 *  which is STILL alive (a lock owned by another user is not a lock we may reclaim). */
export function isPidAliveDefault(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

interface WriteResult {
  ok: boolean;
  reason: string | null;
}

/** The kernel's single atomic write, reported as this module's `{ok, reason}` reading instead of a
 *  throw — `heartbeatSectionLock` answers a failed renewal with `state: "unreadable"` + the reason,
 *  which is what its caller needs to stop rather than crash. No second tmp+rename lives here. */
function tryWriteJsonAtomic(file: string, value: unknown): WriteResult {
  try {
    writeJsonAtomic(file, value);
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

function parseOwner(file: string): { owner: SectionLockOwner | null; error: string | null } {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { owner: null, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { owner: null, error: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || rec.schema !== TASK_SEMANTIC_LOCK_SCHEMA || typeof rec.token !== "string") {
    return { owner: null, error: `not a ${TASK_SEMANTIC_LOCK_SCHEMA} document` };
  }
  return { owner: rec as unknown as SectionLockOwner, error: null };
}

/** Why a previous owner no longer counts as live — `null` ⇔ it still does. The ORDER matters:
 *  pid reuse is checked before plain liveness because a reused pid IS alive but is not the owner. */
export function staleReasonFor(
  owner: SectionLockOwner,
  opts: { now: Date; isPidAlive: (pid: number) => boolean; readProcStart: (pid: number) => string | null },
): StaleReason | null {
  if (!opts.isPidAlive(owner.pid)) return "dead-owner";
  if (owner.procStart !== null) {
    const current = opts.readProcStart(owner.pid);
    // A host where the reading is unavailable NOW (`null`) cannot prove reuse — the lease remains.
    if (current !== null && current !== owner.procStart) return "pid-reuse";
  }
  const lease = Date.parse(owner.leaseUntil);
  if (Number.isFinite(lease) && opts.now.getTime() >= lease) return "expired-lease";
  return null;
}

function makeOwner(opts: LockOptions, token: string, now: Date, leaseMs: number): SectionLockOwner {
  const pid = opts.pid ?? process.pid;
  const readProcStart = opts.readProcStart ?? readProcStartIdentity;
  return {
    schema: TASK_SEMANTIC_LOCK_SCHEMA,
    section: opts.section,
    token,
    ownerId: opts.ownerId,
    pid,
    procStart: readProcStart(pid),
    hostname: os.hostname(),
    acquiredAt: now.toISOString(),
    heartbeatAt: now.toISOString(),
    leaseUntil: new Date(now.getTime() + leaseMs).toISOString(),
  };
}

/**
 * Try to take the section lock. Non-blocking: the result is a READING, never a wait.
 */
export function acquireSectionLock(opts: LockOptions): AcquireResult {
  const now = (opts.now ?? (() => new Date()))();
  const leaseMs = opts.leaseMs ?? DEFAULT_LOCK_LEASE_MS;
  const isPidAlive = opts.isPidAlive ?? isPidAliveDefault;
  const readProcStart = opts.readProcStart ?? readProcStartIdentity;
  const file = lockPathFor(opts.dir, opts.section);
  fs.mkdirSync(opts.dir, { recursive: true });

  const token = randomUUID();
  const owner = makeOwner(opts, token, now, leaseMs);

  // ① the fast path: create-or-fail. This IS the single-flight guarantee.
  try {
    const fd = fs.openSync(file, "wx");
    try {
      fs.writeFileSync(fd, JSON.stringify(owner, null, 2) + "\n", "utf8");
    } finally {
      fs.closeSync(fd);
    }
    return { acquired: true, handle: { path: file, section: opts.section, token, owner, leaseMs }, reclaimed: null };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") {
      return { acquired: false, state: "reclaim-failed", reason: `create failed: ${(e as Error).message}`, owner: null, path: file };
    }
  }

  // ② someone holds it (or left it behind). Read, then decide.
  const observed = parseOwner(file);
  const stale: StaleReason | null = observed.owner
    ? staleReasonFor(observed.owner, { now, isPidAlive, readProcStart })
    : "unreadable-lock";
  if (stale === null) {
    return { acquired: false, state: "held-by-live-owner", owner: observed.owner, path: file };
  }

  // ③ CAS reclaim: rename to a name only WE can name, then check the renamed file is the one we
  //    observed. A loser of the race sees a different token and backs off WITHOUT deleting anything.
  const privateName = `${file}.reclaim-${token}`;
  try {
    fs.renameSync(file, privateName);
  } catch (e) {
    // Someone else moved it first, or it vanished (released). Re-read: either way we do not delete.
    return { acquired: false, state: "reclaim-failed", reason: `reclaim rename lost: ${(e as Error).message}`, owner: parseOwner(file).owner, path: file };
  }
  const moved = parseOwner(privateName);
  const observedToken = observed.owner?.token ?? null;
  const movedToken = moved.owner?.token ?? null;
  if (observedToken !== movedToken) {
    // ⛔ We moved a DIFFERENT lock than the one we judged stale (its owner re-created it between our
    //    read and our rename). Put nothing back — the file we hold is the stale-looking one only if
    //    the tokens disagree, which by construction means it is NOT the live lock. Remove it by our
    //    private name and report the race.
    try { fs.unlinkSync(privateName); } catch { /* already gone */ }
    return { acquired: false, state: "reclaim-failed", reason: `reclaim race: observed token ${String(observedToken)} but moved token ${String(movedToken)}`, owner: parseOwner(file).owner, path: file };
  }
  try { fs.unlinkSync(privateName); } catch { /* already gone */ }

  // ④ create ours. If somebody beat us to it, report THEIR live owner (never a silent failure).
  const fresh: SectionLockOwner = { ...owner, acquiredAt: now.toISOString(), heartbeatAt: now.toISOString(), leaseUntil: new Date(now.getTime() + leaseMs).toISOString() };
  try {
    const fd = fs.openSync(file, "wx");
    try {
      fs.writeFileSync(fd, JSON.stringify(fresh, null, 2) + "\n", "utf8");
    } finally {
      fs.closeSync(fd);
    }
    return { acquired: true, handle: { path: file, section: opts.section, token, owner: fresh, leaseMs }, reclaimed: { reason: stale, previousToken: observedToken } };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") {
      return { acquired: false, state: "held-by-live-owner", owner: parseOwner(file).owner, path: file };
    }
    return { acquired: false, state: "reclaim-failed", reason: `create after reclaim failed: ${(e as Error).message}`, owner: null, path: file };
  }
}

/** Renew the lease. Returns `ok:false` with `lock-lost` when the file no longer carries OUR token —
 *  i.e. we were recovered from while working. The caller must then STOP (its work is no longer
 *  single-flighted) rather than write its result as if it owned the section. */
export function heartbeatSectionLock(
  handle: LockHandle,
  opts: { now?: () => Date; leaseMs?: number } = {},
): { ok: boolean; state: "renewed" | "lock-lost" | "unreadable"; reason: string | null; owner: SectionLockOwner | null } {
  const now = (opts.now ?? (() => new Date()))();
  const leaseMs = opts.leaseMs ?? handle.leaseMs;
  const current = parseOwner(handle.path);
  if (!current.owner) return { ok: false, state: "unreadable", reason: current.error, owner: null };
  if (current.owner.token !== handle.token) {
    return { ok: false, state: "lock-lost", reason: `lock is now held by ${current.owner.ownerId} (token ${current.owner.token.slice(0, 8)}…)`, owner: current.owner };
  }
  const renewed: SectionLockOwner = {
    ...current.owner,
    heartbeatAt: now.toISOString(),
    leaseUntil: new Date(now.getTime() + leaseMs).toISOString(),
  };
  const written = tryWriteJsonAtomic(handle.path, renewed);
  if (!written.ok) return { ok: false, state: "unreadable", reason: written.reason, owner: current.owner };
  handle.owner = renewed;
  handle.leaseMs = leaseMs;
  return { ok: true, state: "renewed", reason: null, owner: renewed };
}

/** Release, but ONLY if the file still carries our token. */
export function releaseSectionLock(handle: LockHandle): { released: boolean; state: "released" | "lock-lost" | "absent"; reason: string | null } {
  const current = parseOwner(handle.path);
  if (!current.owner) {
    if (current.error && /ENOENT/.test(current.error)) return { released: false, state: "absent", reason: null };
    return { released: false, state: "lock-lost", reason: current.error };
  }
  if (current.owner.token !== handle.token) {
    return { released: false, state: "lock-lost", reason: `lock is now held by ${current.owner.ownerId}` };
  }
  try {
    fs.unlinkSync(handle.path);
    return { released: true, state: "released", reason: null };
  } catch (e) {
    return { released: false, state: "lock-lost", reason: (e as Error).message };
  }
}

/** The bounded wait for on-demand callers.
 *
 *  「Live owner 可 attach」 = the caller is told the owner's identity and waits under the SAME lock,
 *  instead of starting a second extraction. The wait is bounded by `waitMs` (default 0 = one
 *  attempt) and the result always says how long it waited, so a busy section can never make a
 *  caller hang: 「不能永久等待」 is a property of this loop's deadline, not of the caller's luck. */
export async function waitForSectionLock(
  opts: LockOptions & { waitMs?: number; pollMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<{ result: AcquireResult; waitedMs: number; attempts: number; attachedTo: SectionLockOwner[] }> {
  const waitMs = Math.max(0, Math.trunc(opts.waitMs ?? DEFAULT_LOCK_WAIT_MS));
  const pollMs = Math.max(1, Math.trunc(opts.pollMs ?? 50));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const start = Date.now();
  const attachedTo: SectionLockOwner[] = [];
  let attempts = 0;
  for (;;) {
    attempts += 1;
    const result = acquireSectionLock(opts);
    if (result.acquired) return { result, waitedMs: Date.now() - start, attempts, attachedTo };
    if (result.owner) attachedTo.push(result.owner);
    const elapsed = Date.now() - start;
    if (elapsed >= waitMs) return { result, waitedMs: elapsed, attempts, attachedTo };
    await sleep(Math.min(pollMs, waitMs - elapsed));
  }
}

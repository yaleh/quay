// worktree-disposal.ts — the ONE worktree-disposal exit for plugin/scripts
// (tasks/gap-fan-in-cleanup-locked-worktree-falsifies-landed-round).
//
// WHY THIS EXISTS. A worker that isolates itself with the HARNESS's worktree guard
// (`EnterWorktree`, which lands at `<root>/.claude/worktrees/<task>`) gets a worktree that git has
// LOCKED, with the harness session in the lock reason. Every quay disposal site issued exactly one
// `git worktree remove --force <path>`, and git refuses a locked worktree however many `--force`
// flags you pass exactly once:
//
//   $ git worktree lock --reason "claude session x (pid 1)" ../wt
//   $ git worktree remove --force ../wt
//   fatal: cannot remove a locked working tree, lock reason: claude session x (pid 1)
//   use 'remove -f -f' to override or unlock first
//   exit=128
//
// The refusal is IMMEDIATE (measured wall_ms=6 in the production logs) — not a timeout, not a race.
// The consequence was not merely a dirty disk: the landing judge treated "leftover worktree" as a
// falsifier of LANDING, so a round whose ff had already landed and whose flip-done had already
// succeeded was written to `worker-outcome.jsonl` as `exited-not-landed` — the only landing carrier
// in the system contradicting itself inside one JSON object. Five production rounds on 2027-01-01,
// 5/5, no exception.
//
// So disposal now has one implementation: unlock the lock that was in the way (the TARGETED step —
// it names what it removed), then remove, then optionally drop the task branch. Callers keep their
// own failure semantics (some only trace, some flip a state line); what converges here is the
// SEQUENCE, because the sequence is what was wrong.
//
// THREE STATES, NEVER TWO (hard rule 3b). `removed` is `true` / `false` / `null`:
//   true  = the worktree is no longer registered (`git worktree list` no longer names it);
//   false = it is STILL registered ⇒ git refused, and `removeStderr` carries the verbatim reason;
//   null  = the question could not be asked (git never ran, or the registry itself was unreadable).
// Folding `null` into `true` would print an instrument failure in the shape of a success — the exact
// class of bug this file exists to remove from the landing judge.
//
// ⛔ TWO INVOCATIONS, ONE JUDGE. This module carries a sync and an async invoker because
// `git-runner.ts` is sync-only and one call site (worker-driver's superseded reclaim loop) runs
// inside a long-lived coordination loop where a `spawnSync` git freezes every other task's round.
// The INVOCATION differs; the CLASSIFICATION does not — both feed `judgeDisposal`, so the reading
// cannot drift between them. (Same disposition as worker-driver's own `runAsync(["git", …])` call,
// which exists for the same reason.)

import * as fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { git } from "./git-runner.ts";

/** What the unlock step did. Five values, not a boolean: "the lock is gone" and "there was no lock"
 *  are different readings and a future caller may need to tell them apart; "skipped" is the negative
 *  arm's own state (⛔ it must not read as either success or failure). */
export type UnlockReading =
  | "unlocked"        // a lock was present and git removed it
  | "not-locked"      // git answered "is not locked" — nothing to do, the common case
  | "not-a-worktree"  // git answered "is not a working tree" — nothing is registered at that path
  | "failed"          // git refused for some OTHER reason (see unlockStderr)
  | "skipped";        // the caller turned the step off (negative arm / override path)

export interface DisposeWorktreeOptions {
  /** Repo root; every git call is `git -C <root> …`. */
  root: string;
  /** Absolute or root-relative path of the worktree to dispose of. */
  path: string;
  /** Task branch to drop after a successful removal (`git branch -D <branch>`). Omitted/null ⇒ no
   *  branch step (many callers own only the worktree). */
  branch?: string | null;
  /** Run the targeted `git worktree unlock` first. Default true — this IS the fix. */
  unlock?: boolean;
  /** How many `--force` flags to pass to `remove`. Default 2 (`-f -f`), which git documents as the
   *  override for a locked worktree. Kept a knob because the negative arm must reproduce the OLD
   *  single-`--force` failure to prove which step does the work. */
  force?: number;
  /** Per-git-invocation timeout. Default {@link DISPOSE_TIMEOUT_MS}. */
  timeoutMs?: number;
}

export interface DisposeWorktreeResult {
  /** true = no longer registered · false = still registered (git refused) · null = could not ask. */
  removed: boolean | null;
  path: string;
  unlock: UnlockReading;
  /** Verbatim git stderr for the unlock step (kept even when the step "succeeded quietly" is not a
   *  thing — a non-zero unlock ALWAYS reports why, per the task's requirement that a non-locked
   *  worktree's exit≠0 be ignorable but never silent). */
  unlockStderr: string | null;
  /** Exit code of the `remove` invocation (`null` = it never ran). */
  removeExit: number | null;
  /** Verbatim git stderr of `remove` — the line the fan-in log was missing. */
  removeStderr: string | null;
  /** true = `remove` exited non-zero but the worktree is gone anyway (already absent). Distinguishes
   *  "git refused" from "there was nothing to refuse" without collapsing either into a bare false. */
  absentAfterFailure: boolean;
  /** The registry reading (`git worktree list --porcelain`), consulted only when `remove` failed.
   *  true = still registered · false = gone · null = not consulted or unreadable. */
  stillRegistered: boolean | null;
  branch: string | null;
  /** true = the branch ref is gone · false = `git branch -D` refused · null = not attempted. */
  branchDeleted: boolean | null;
  branchStderr: string | null;
  /** Why the question could not be answered. Non-null iff `removed === null`. */
  reason: string | null;
}

export const DISPOSE_TIMEOUT_MS = 60_000;
const REGISTRY_TIMEOUT_MS = 5_000;

/** Unlink the readings from one disposal attempt, in both the sync and the async invoker. */
interface DisposalReadings {
  path: string;
  branch: string | null;
  unlockSkipped: boolean;
  unlock: { status: number; stderr: string };
  remove: { status: number; stderr: string };
  /** `git worktree list --porcelain` → registered paths, or null when unreadable. */
  registry: string[] | null;
  /** `git branch -D` result, or null when the step was not reached. */
  branchDelete: { status: number; stderr: string } | null;
}

/** Path comparison that tolerates the alias/symlink difference the goal-driver already documented
 *  (`/data/home/yale/...` vs `/home/yale/...` pointing at it): git registers the REAL path, callers
 *  usually hold the alias. */
function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => {
    const abs = path.resolve(p);
    try {
      return fs.realpathSync(abs);
    } catch {
      return abs;
    }
  };
  return norm(a) === norm(b);
}

/** The registered worktree paths of `root`. `null` = the listing could not be read (⛔ never an
 *  empty array standing in for "none registered": every repository has at least its main worktree,
 *  so zero parsed entries means the output was not what we think it is). */
export function registeredWorktreePaths(root: string, timeoutMs: number = REGISTRY_TIMEOUT_MS): string[] | null {
  const r = git(root, ["worktree", "list", "--porcelain"], { timeout: timeoutMs });
  if (r.status !== 0) return null;
  const out: string[] = [];
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) {
      const p = line.slice("worktree ".length).trim();
      if (p !== "") out.push(p);
    }
  }
  return out.length === 0 ? null : out;
}

/** The unlock step's reading. git's own wording is the classifier — no exit-code guessing:
 *   exit 0                        ⇒ a lock was removed            ⇒ "unlocked"
 *   "is not locked"               ⇒ nothing to remove             ⇒ "not-locked"
 *   "is not a working tree"       ⇒ nothing registered there      ⇒ "not-a-worktree"
 *   anything else                 ⇒ "failed" (unlockStderr names it)
 *  ⛔ `status: -1` (process never ran) is "failed": it is NOT "not-locked". */
function classifyUnlock(readings: DisposalReadings): UnlockReading {
  if (readings.unlockSkipped) return "skipped";
  const { status, stderr } = readings.unlock;
  if (status === 0) return "unlocked";
  if (/is not locked/i.test(stderr)) return "not-locked";
  if (/is not a working tree/i.test(stderr)) return "not-a-worktree";
  return "failed";
}

/** Apply the judgement to the readings — the half that must not drift between invokers. */
function judgeDisposal(readings: DisposalReadings): DisposeWorktreeResult {
  const unlock = classifyUnlock(readings);
  const removeStderr = readings.remove.stderr.trim() === "" ? null : readings.remove.stderr.trim();
  const base = {
    path: readings.path,
    unlock,
    unlockStderr: readings.unlock.stderr.trim() === "" ? null : readings.unlock.stderr.trim(),
    removeExit: readings.remove.status < 0 ? null : readings.remove.status,
    removeStderr,
    branch: readings.branch,
    branchDeleted: null,
    branchStderr: null,
  };
  const branchStep = (removed: boolean | null): Pick<DisposeWorktreeResult, "branchDeleted" | "branchStderr"> => {
    if (!removed || readings.branchDelete === null) return { branchDeleted: null, branchStderr: null };
    return {
      branchDeleted: readings.branchDelete.status === 0,
      branchStderr: readings.branchDelete.stderr.trim() === "" ? null : readings.branchDelete.stderr.trim(),
    };
  };

  // The process never ran (git absent / killed by the timeout): the question was not asked.
  if (readings.remove.status < 0) {
    return {
      ...base,
      removed: null,
      absentAfterFailure: false,
      stillRegistered: null,
      ...branchStep(null),
      reason: "git could not be invoked for `worktree remove`",
    };
  }

  if (readings.remove.status === 0) {
    // git's own contract: exit 0 on `remove` means the worktree is unregistered. The registry is not
    // re-read here (`stillRegistered: null` = not consulted) — asserting a reading we did not take
    // would be exactly the fake-measurement shape hard rule 4 forbids.
    return { ...base, removed: true, absentAfterFailure: false, stillRegistered: null, ...branchStep(true), reason: null };
  }

  // Non-zero exit. Decide on the REGISTRY, not on the exit code: "removed" is a post-condition
  // about registration, and an already-absent path exits 128 ("is not a working tree") too.
  if (readings.registry === null) {
    return {
      ...base,
      removed: null,
      absentAfterFailure: false,
      stillRegistered: null,
      ...branchStep(null),
      reason: "git worktree remove exited non-zero and the worktree registry was unreadable",
    };
  }
  const stillRegistered = readings.registry.some((p) => samePath(p, readings.path));
  if (stillRegistered) {
    return { ...base, removed: false, absentAfterFailure: false, stillRegistered: true, ...branchStep(false), reason: null };
  }
  return { ...base, removed: true, absentAfterFailure: true, stillRegistered: false, ...branchStep(true), reason: null };
}

function normalizeForce(force: number | undefined): number {
  // `--force` repeated is what git reads; 0 or negative would be "remove without force", which no
  // caller wants (a dirty worktree would block forever) ⇒ clamp to at least one.
  if (force === undefined) return 2;
  return Math.max(1, Math.floor(force));
}

/** The `remove` argv — ONE literal for both invokers. Repeated `--force` is how git is told to
 *  override a LOCK (`-f -f`); one `--force` overrides dirty state only and is refused with exit 128
 *  on a locked worktree (measured), which is the whole bug this module removes. */
function removeArgv(path: string, force: number): string[] {
  return ["worktree", "remove", ...Array.from({ length: force }, () => "--force"), path];
}

/** The `unlock` argv. git itself words the two ignorable failures ("is not locked" / "is not a
 *  working tree"), which is why {@link classifyUnlock} reads stderr instead of guessing from exit. */
function unlockArgv(path: string): string[] {
  return ["worktree", "unlock", path];
}

/** Dispose of one worktree: unlock (targeted) → `remove --force…` → optional `branch -D`.
 *
 *  Synchronous; use {@link disposeWorktreeAsync} inside a long-lived loop. Both share this module's
 *  classification, so a caller picks on its blocking posture only. */
export function disposeWorktree(opts: DisposeWorktreeOptions): DisposeWorktreeResult {
  const timeoutMs = opts.timeoutMs ?? DISPOSE_TIMEOUT_MS;
  const force = normalizeForce(opts.force);
  const unlockSkipped = opts.unlock === false;
  const branch = opts.branch ?? null;
  const run = (args: string[]): { status: number; stderr: string } => {
    const r = git(opts.root, args, { timeout: timeoutMs });
    return { status: r.status, stderr: r.stderr };
  };
  const unlockRead = unlockSkipped ? { status: 0, stderr: "" } : run(unlockArgv(opts.path));
  const removeRead = run(removeArgv(opts.path, force));
  const registry = removeRead.status === 0 || removeRead.status < 0 ? null : registeredWorktreePaths(opts.root);
  const branchDelete = branch !== null && removeRead.status === 0 ? run(["branch", "-D", branch]) : null;
  return judgeDisposal({
    path: opts.path, branch, unlockSkipped,
    unlock: unlockRead, remove: removeRead, registry, branchDelete,
  });
}

/** `disposeWorktree`'s async twin: same steps, same judge, non-blocking invocations. */
export async function disposeWorktreeAsync(opts: DisposeWorktreeOptions): Promise<DisposeWorktreeResult> {
  const timeoutMs = opts.timeoutMs ?? DISPOSE_TIMEOUT_MS;
  const force = normalizeForce(opts.force);
  const unlockSkipped = opts.unlock === false;
  const branch = opts.branch ?? null;
  // The unlock step runs even for a path we believe is unlocked: it is one cheap call and it is the
  // only place that READS "was locked" vs "was not" (the classification is a reading, not a guess).
  const unlockRead = unlockSkipped
    ? { status: 0, stderr: "" }
    : await gitAsync(opts.root, unlockArgv(opts.path), timeoutMs);
  const removeRead = await gitAsync(opts.root, removeArgv(opts.path, force), timeoutMs);
  const registry = removeRead.status === 0 || removeRead.status < 0
    ? null
    : await gitAsyncRegistry(opts.root);
  const branchDelete = branch !== null && removeRead.status === 0
    ? await gitAsync(opts.root, ["branch", "-D", branch], timeoutMs)
    : null;
  return judgeDisposal({
    path: opts.path, branch, unlockSkipped,
    unlock: unlockRead, remove: removeRead, registry, branchDelete,
  });
}

/** Async registry read. `null` = unreadable — same rule as {@link registeredWorktreePaths}. */
async function gitAsyncRegistry(root: string): Promise<string[] | null> {
  const r = await gitAsync(root, ["worktree", "list", "--porcelain"], REGISTRY_TIMEOUT_MS);
  if (r.status !== 0) return null;
  const out: string[] = [];
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) {
      const p = line.slice("worktree ".length).trim();
      if (p !== "") out.push(p);
    }
  }
  return out.length === 0 ? null : out;
}

/** One `git -C <root> <args…>` as a child process, resolving (never rejecting).
 *  `status: -1` = the process never ran / was killed by the timeout — the callers above read that
 *  as "could not ask", never as a git exit code. */
function gitAsync(
  root: string,
  args: string[],
  timeoutMs: number,
): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("git", ["-C", root, "-c", "core.quotepath=false", ...args], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      resolve({ status: -1, stdout: "", stderr: "" });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (status: number): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ status, stdout, stderr });
    };
    timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
      finish(-1);
    }, timeoutMs);
    child.stdout?.on("data", (d: Buffer | string) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d: Buffer | string) => {
      stderr += d.toString();
    });
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code ?? -1));
  });
}

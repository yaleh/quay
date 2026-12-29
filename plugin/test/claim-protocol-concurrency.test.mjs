// @test-group engine
// gap-claim-atomic-admission — the SHARED-REMOTE claim ADMISSION boundary, exercised end-to-end
// against isolated local bare remotes (goal AC-1025's second named carrier).
//
// WHAT IS MEASURED, and how. The production path is `bash plugin/scripts/claim-task.sh <id> --remote
// <bare-repo> --check-touches --json`, i.e. the REAL wrapper driving the REAL admission adapter in
// plugin/scripts/claim-task.ts against the canonical claim-state ref `refs/heads/quay/claim-ledger`
// (expected-old-OID CAS). A `git` shim on PATH makes the millisecond window deterministic:
//   • it holds every `ls-remote` at barrier 1 and every `push` at barrier 2, so two claim processes
//     provably DECIDE from the SAME old snapshot before either may write (AC1's "same old
//     snapshot" is asserted from each process's own first evaluation revision, not from timing);
//   • it can fail the canonical-ref push DEFINITELY (the remote "cannot be read") or AMBIGUOUSLY
//     (the real push lands, then the client is told the transport broke), which is the only way to
//     produce the two transport arms from outside.
//
// WHAT EACH ARM PROVES:
//   AC1  same-task and overlapping-distinct-Touches synchronized pairs ⇒ exactly ONE admission;
//        a synchronized disjoint pair ⇒ BOTH admitted (and the CAS loser retries on a re-read);
//        the unset-remote (single-machine) path ⇒ unchanged: exit 2, no claim, no remote contact.
//   AC2  a CAS conflict ⇒ a FRESH complete snapshot read (second revision differs) and a COMPLETE
//        Touches re-evaluation against the enlarged live set; a definite remote failure ⇒ a distinct
//        `remote-failure` verdict, exit 2, canonical state byte-identical and the next claim still
//        works; an ambiguous CAS ⇒ reconciled by READING the canonical ref: admitted exactly once,
//        one ledger entry, one marker, one ledger push.
//   AC3  every remote any claim touches is a bare repo THIS TEST created under os.tmpdir(); the shim
//        refuses any other target (exit 97 + violation), and that guard is proven able to fail by a
//        negative control aimed at a second test-created bare repo that is not the allowed one.
//        Nothing here reads the repo's own remotes except to prove they are never named.
//
// ISOLATION (test-isolation contract): per-run `mkdtempSync` roots, per-machine HOME, no fixed path,
// no shared build artifact, no network remote, no `release`/`reclaim` invocation.
//
// HOST FORK EXHAUSTION (gap-claim-cas-ls-remote-fork-eagain). Every fixture-side git call forks
// (`ls-remote`/`fetch` ⇒ `git-upload-pack`, `push` ⇒ `git-receive-pack`), and on a shared host that
// fork can fail with `cannot fork() … Resource temporarily unavailable` — an environment property,
// not a property of the CAS these arms measure. All of them now go through ONE path,
// {@link gitSyncRetrying}, which retries ONLY that signature, BOUNDED by
// {@link FORK_RETRY_MAX_ATTEMPTS}, and returns the last real failure when the budget is spent. Its
// two negative controls below are what make the 20-run "0 hits" reading non-vacuous: a deterministic
// error must still surface on the FIRST attempt, and the AC2/AC3 carrier proves the fixture's own
// `ls-remote of the test remote must succeed` assertion can still fire.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CLAIM_LEDGER_FILE, CLAIM_LEDGER_REF, decodeLedger } from "../scripts/claim-task.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTaskSh = join(repoRoot, "plugin", "scripts", "claim-task.sh");
const claimTaskTs = join(repoRoot, "plugin", "scripts", "claim-task.ts");
const releaseTaskSh = join(repoRoot, "plugin", "scripts", "release-task.sh");

// Real git resolved ONCE before any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim is installed (got '${REAL_GIT}')`);
const TMP_REAL = realpathSync(tmpdir());

// ── shared records (flushed before each world is deleted, asserted by later tests) ───────────────
const guard = { worlds: [], claims: [] };

function shq(p) {
  return `'${String(p).replace(/'/g, `'\\''`)}'`;
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch (_) {
    /* best-effort */
  }
}

function makeTmp(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), `claim-conc-${prefix}-`)));
}

const homeByPath = new Map();

/** Env for a git whose repo/machine path is `cwd`: that machine's HOME, never a shared one. */
function hostEnv(cwd, extra = {}) {
  const home = homeByPath.get(cwd);
  const env = { ...process.env, ...extra };
  if (home) {
    env.HOME = home;
    env.GIT_CONFIG_GLOBAL = join(home, ".gitconfig");
    env.GIT_CONFIG_SYSTEM = "/dev/null";
    env.XDG_CONFIG_HOME = join(home, ".config");
  }
  delete env.QUAY_CLAIM_REMOTE; // no arm may inherit a configured claim remote
  return env;
}

// ── the fixture's git call path: a BOUNDED retry for host fork exhaustion ───────────────────────
//
// WHY THIS EXISTS. Every fixture-side git call forks: `ls-remote` and `fetch` start
// `git-upload-pack`, `push` starts `git-receive-pack`. On a shared host under fork pressure those
// forks fail, and the failure arrives in one of two shapes:
//   ① the LAUNCHER never ran  — `spawnSync` reports it with `error.code` (EAGAIN / ENOMEM / …) and
//      `status: null`;
//   ② git ran but could not fork its child — stderr carries
//      `error: cannot fork() for git-upload-pack '<path>': Resource temporarily unavailable`
//      (and git exits 128).
// Neither shape is a property of the thing these arms measure (the claim CAS), so the call is
// retried — BOUNDED, and ONLY for those two shapes (gap-claim-cas-ls-remote-fork-eagain).
//
// ⛔ AC4 — the retry budget is a CAP and the predicate is NARROW, both readable here:
//   • {@link FORK_RETRY_MAX_ATTEMPTS} is the whole budget (never "retry until it works");
//   • {@link isForkExhaustion} is the only thing that may consume it, and it requires the EAGAIN
//     signature above — a remote that does not exist, an unresolvable path, a missing ref, an auth
//     failure or this file's own shim refusals (exit 97/98) are DETERMINISTIC and are returned on the
//     FIRST attempt, unchanged;
//   • when the budget is spent the LAST REAL FAILURE is returned unchanged
//     ({@link FORK_ONLY_POLICY.onExhausted}). A host that cannot fork therefore still fails the arm —
//     it is never converted into an empty remote, which would make AC1's reading an echo (hard 规则
//     3b / 4推论三: a check that cannot take false measures nothing).
//   • a status-0 result is never retried (a success is not a failure), whatever the policy says.
//
// ⛔ TWO CONTROL SEAMS (off in every normal run — no arm sets either; both are read at call time):
//   QUAY_CC_NEGCTL_REMOTE=<path>   — makes the AC2 carrier arm run {@link lsRemoteRefs} against
//                                    `<path>`; pointed at a path that does not exist, that arm
//                                    reproduces the FIXTURE'S OWN assertion (`ls-remote of the test
//                                    remote must succeed`) as a RED reading.
//   QUAY_CC_RETRY_PREDICATE=all    — replaces {@link FORK_ONLY_POLICY} with
//                                    {@link RETRY_EVERYTHING_POLICY}, the AC3 mutation: "retry every
//                                    error", including what that mutation must imply (once every error
//                                    is retryable, "budget spent" can no longer mean "the host cannot
//                                    fork", so the mutation lets the call through). AC3 requires the
//                                    carrier to turn GREEN under it and RED again once restored.
export const FORK_RETRY_MAX_ATTEMPTS = 4;
/** Linear backoff between attempts: 25/50/75 ms ⇒ ≤150 ms of added latency for the whole budget. */
export const FORK_RETRY_BACKOFF_MS = 25;
/** `spawnSync`'s own failure codes that mean "this host could not give us a process". */
const SPAWN_EXHAUSTION_CODES = new Set(["EAGAIN", "ENOMEM", "EMFILE", "ENFILE"]);
/** The transport children git forks for the three remote verbs this fixture uses. */
const FORKED_TRANSPORT = /(?:git-upload-pack|git-receive-pack|upload-pack|receive-pack)/;

/** AC4's predicate: does this result carry the signature of a HOST that could not fork? */
export function isForkExhaustion(r) {
  if (!r || r.status === 0) return false; // a success is never retried
  if (SPAWN_EXHAUSTION_CODES.has(String(r.error?.code ?? ""))) return true; // ① launcher never ran
  const stderr = String(r.stderr ?? "");
  if (/cannot fork\(\)/i.test(stderr)) return true; // ② git ran, its child did not
  return /Resource temporarily unavailable/i.test(stderr) && FORKED_TRANSPORT.test(stderr);
}

/** A retry policy = (a) what may consume the budget, (b) what a spent budget means. */
export const FORK_ONLY_POLICY = {
  name: "fork-only",
  matches: isForkExhaustion,
  /** Bounded: the last real failure travels unchanged, so the arm still reds. */
  onExhausted: (last) => last,
};

/** ⛔ THE AC3 MUTATION — never the shipped predicate. Widening the predicate to "every error" also
 *  removes the only meaning the spent budget had, so this mutant admits the call. It exists so the
 *  negative control can be shown to DISTINGUISH the two predicates (AC3's three readings); it is
 *  reachable only through `QUAY_CC_RETRY_PREDICATE=all`. */
export const RETRY_EVERYTHING_POLICY = {
  name: "retry-everything",
  matches: (r) => r.status !== 0,
  onExhausted: () => ({ status: 0, stdout: "", stderr: "", error: null }),
};

/** Which policy this process uses. An unknown value keeps the SHIPPED predicate (a typo must never
 *  widen the classifier). */
export function activeRetryPolicy() {
  return (process.env.QUAY_CC_RETRY_PREDICATE ?? "") === "all" ? RETRY_EVERYTHING_POLICY : FORK_ONLY_POLICY;
}

/** Legible accounting: how many attempts the budget actually bought, and on what. Printed by the
 *  file's REPORT block so a run says out loud whether the retry fired. */
const forkRetry = { attempts: 0, retried: 0 };
export function forkRetryReadout() {
  return { policy: activeRetryPolicy().name, maxAttempts: FORK_RETRY_MAX_ATTEMPTS, ...forkRetry };
}

/** Synchronous sleep — this call path is `spawnSync`-shaped, so `setTimeout` is not available. */
function syncSleep(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** THE fixture's git call path. `{status, stdout, stderr, error, attempts}` — `attempts` is the
 *  reading AC4 needs ("was this retried?"), and is 1 for every deterministic error.
 *  `opts.attempt` is the seam the positive control uses to drive the CI's OWN stderr signature
 *  through the shipped classifier without needing a host that actually cannot fork. */
export function gitSyncRetrying(cwd, args, opts = {}) {
  const policy = opts.policy ?? activeRetryPolicy();
  const maxAttempts = Math.max(1, Math.trunc(opts.attempts ?? FORK_RETRY_MAX_ATTEMPTS));
  const env = opts.env ?? hostEnv(cwd);
  const attempt = opts.attempt ?? ((argv) => spawnSync("git", argv, { encoding: "utf8", env }));
  let last = null;
  for (let n = 1; n <= maxAttempts; n += 1) {
    const res = attempt(["-C", cwd, ...args]) ?? {};
    last = { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", error: res.error ?? null, attempts: n };
    forkRetry.attempts += 1;
    if (!policy.matches(last)) return last;
    forkRetry.retried += 1;
    if (n < maxAttempts) syncSleep(FORK_RETRY_BACKOFF_MS * n);
  }
  return { ...policy.onExhausted(last), attempts: maxAttempts };
}

function gitAt(cwd, ...args) {
  return gitSyncRetrying(cwd, args);
}

function writeTask(dir, id, touchesLines) {
  mkdirSync(join(dir, "tasks"), { recursive: true });
  writeFileSync(
    join(dir, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ready\n---\n\n## Touches\n\n${touchesLines.map((t) => `- ${t}`).join("\n")}\n`,
    "utf8",
  );
}

// ── the git shim: remote guard + two barriers + two injectable transport faults ──────────────────

/**
 * Bash source of the PATH `git` shim. Four mechanical responsibilities, no claim logic:
 *   1. GUARD — for `ls-remote` / `fetch` / `push`, the named remote must resolve to the one bare repo
 *      this test created. Anything else (another path, a network URL, a production remote) is exit 97
 *      plus a `violation:` audit line, so isolation is structural rather than promised.
 *   2. AUDIT — every invocation appends `git <sub> <resolved-target> :: <argv>`, which is how the
 *      assertions count ledger pushes vs marker pushes (they are different refs, not different code).
 *   3. BARRIERS (only when QUAY_CC_BARRIER is set) — `ls-remote` waits for `ls-go`; `push` waits for
 *      `push-go`. The parent releases `ls-go` once BOTH claim processes are parked there, and
 *      `push-go` only after BOTH snapshot reads have returned and been recorded. Two processes thus
 *      provably DECIDE from the same old snapshot.
 *   4. FAULTS (only when QUAY_CC_PUSH_MODE is set, and only for the canonical-ref push):
 *        definite  — the push is never executed; the client sees an unreachable repository (exit 128).
 *        ambiguous — the push IS executed (so the server applied the CAS) and THEN the client is told
 *                    the remote hung up (exit 128): "applied but the response was lost".
 */
function shimSource(realGit, allowedRemote, auditFile) {
  return `#!/usr/bin/env bash
set -uo pipefail
REAL_GIT=${shq(realGit)}
ALLOWED=${shq(allowedRemote)}
AUDIT=${shq(auditFile)}
B="\${QUAY_CC_BARRIER:-}"
MODE="\${QUAY_CC_PUSH_MODE:-}"
args=("$@")
i=0; sub=""; subidx=-1; gitdir=""
while [ "$i" -lt "\${#args[@]}" ]; do
  a="\${args[$i]}"
  if [ "$a" = "-C" ]; then gitdir="\${args[$((i+1))]:-}"; i=$((i+2)); continue; fi
  case "$a" in
    -*) i=$((i+1)); continue ;;
    *) sub="$a"; subidx="$i"; break ;;
  esac
done
remote=""
case "$sub" in
  ls-remote|fetch|push)
    j=$((subidx+1))
    while [ "$j" -lt "\${#args[@]}" ]; do
      a="\${args[$j]}"
      case "$a" in
        -*) j=$((j+1)); continue ;;
        *) remote="$a"; break ;;
      esac
    done
    case "$remote" in
      ''|http://*|https://*|ssh://*|git://*|git@*)
        echo "violation: non-local remote '$remote' for $sub" >> "$AUDIT"; exit 97 ;;
    esac
    case "$remote" in
      /*) cand="$remote" ;;
      *) cand="\${gitdir:-$PWD}/$remote" ;;
    esac
    d="$(dirname "$cand")"
    if ! dabs="$(cd "$d" 2>/dev/null && pwd -P)"; then
      echo "violation: unresolvable remote '$remote' for $sub" >> "$AUDIT"; exit 97
    fi
    cand="$dabs/$(basename "$cand")"
    if [ "$cand" != "$ALLOWED" ]; then
      echo "violation: $sub remote outside the test-created bare repo: '$remote' -> '$cand' (allowed '$ALLOWED')" >> "$AUDIT"
      exit 97
    fi
    ;;
esac
echo "git $sub \${remote:-.} :: $*" >> "$AUDIT"
if [ "$sub" = "ls-remote" ] && [ -n "$B" ]; then
  touch "$B/ls-reached.$$"
  n=0
  while [ ! -e "$B/ls-go" ]; do n=$((n+1)); if [ "$n" -gt 3000 ]; then echo "violation: barrier timeout (ls-go)" >> "$AUDIT"; exit 98; fi; sleep 0.01; done
  "$REAL_GIT" "$@" > "$B/ls-out.$$"
  rc=$?
  touch "$B/ls-done.$$"
  cat "$B/ls-out.$$"
  exit "$rc"
fi
if [ "$sub" = "push" ] && [ -n "$B" ]; then
  touch "$B/push-reached.$$"
  n=0
  while [ ! -e "$B/push-go" ]; do n=$((n+1)); if [ "$n" -gt 3000 ]; then echo "violation: barrier timeout (push-go)" >> "$AUDIT"; exit 98; fi; sleep 0.01; done
fi
case "$sub::$MODE" in
  push::definite)
    case "$*" in
      *refs/heads/quay/claim-ledger*)
        echo "fatal: '$remote' does not appear to be a git repository" >&2
        echo "fatal: Could not read from remote repository." >&2
        exit 128 ;;
    esac ;;
  push::ambiguous)
    case "$*" in
      *refs/heads/quay/claim-ledger*)
        "$REAL_GIT" "$@" > /dev/null 2>&1
        echo "fatal: the remote end hung up unexpectedly" >&2
        exit 128 ;;
    esac ;;
esac
exec "$REAL_GIT" "$@"
`;
}

// ── world construction ──────────────────────────────────────────────────────────────────────────

/**
 * One isolated world: a test-created bare "shared" repo, two machine clones (separate HOME each),
 * and the git shim. `root` is created (and removed) at the test's own call site via `withWorld`.
 */
function makeWorld(prefix) {
  const root = makeTmp(prefix);
  const shared = join(root, "shared.git");
  const a = join(root, "machine-a");
  const b = join(root, "machine-b");
  const homes = { a: join(root, "home-a"), b: join(root, "home-b") };
  for (const h of Object.values(homes)) {
    mkdirSync(h, { recursive: true });
    writeFileSync(join(h, ".gitconfig"), "[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n", "utf8");
  }
  homeByPath.set(root, homes.a);
  homeByPath.set(shared, homes.a);
  homeByPath.set(a, homes.a);
  homeByPath.set(b, homes.b);

  assert.equal(gitAt(root, "init", "-q", "--bare", shared).status, 0, "the test must create its own bare remote");
  assert.equal(gitAt(root, "clone", "-q", shared, a).status, 0, "clone machine A");
  gitAt(a, "config", "user.name", "machine-a");
  gitAt(a, "config", "user.email", "a@example.com");

  const shimDir = join(root, "shim-bin");
  mkdirSync(shimDir, { recursive: true });
  const auditFile = join(root, "git-guard-audit.log");
  writeFileSync(auditFile, "");
  const sharedReal = realpathSync(shared);
  writeFileSync(join(shimDir, "git"), shimSource(REAL_GIT, sharedReal, auditFile), "utf8");
  chmodSync(join(shimDir, "git"), 0o755);
  return { root, shared, sharedReal, a, b, homes, shimDir, auditFile };
}

function seedAndCloneB(w, tasks) {
  for (const [id, touches] of Object.entries(tasks)) writeTask(w.a, id, touches);
  assert.equal(gitAt(w.a, "add", "-A").status, 0);
  assert.equal(gitAt(w.a, "commit", "-q", "-m", "seed task board").status, 0, "the seed commit must succeed");
  assert.equal(gitAt(w.a, "push", "-q", "origin", "HEAD:master").status, 0, "the seed push must succeed");
  assert.equal(gitAt(w.root, "clone", "-q", w.shared, w.b).status, 0, "clone machine B");
  gitAt(w.b, "config", "user.name", "machine-b");
  gitAt(w.b, "config", "user.email", "b@example.com");
}

/** Build, use, flush the audit, then delete a world — in that order, even when an assertion fails. */
async function withWorld(prefix, fn) {
  const w = makeWorld(prefix);
  try {
    await fn(w);
  } finally {
    try {
      const lines = readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
      guard.worlds.push({
        root: w.root,
        shared: w.sharedReal,
        claims: guard.claims.filter((c) => c.remote.startsWith(w.root + sep)).length,
        bare: gitAt(w.sharedReal, "rev-parse", "--is-bare-repository").stdout.trim(),
        gitInvocations: lines.length,
        guardable: lines.filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length,
        violations: lines.filter((l) => l.startsWith("violation:")),
      });
    } catch (_) {
      /* the audit is best-effort once a test already failed */
    }
    cleanup(w.root);
  }
}

// ── spawning claim processes ────────────────────────────────────────────────────────────────────

function machineEnv(w, machine, extra = {}) {
  return hostEnv(w[machine], {
    PATH: `${w.shimDir}:${process.env.PATH}`,
    QUAY_CC_BARRIER: "",
    QUAY_CC_PUSH_MODE: "",
    ...extra,
    HOME: w.homes[machine],
  });
}

/** The claim argv: the REAL wrapper, the REAL adapter, an explicit test-created remote, JSON report. */
function claimArgv(w, machine, taskId, extra = []) {
  return [claimTaskSh, taskId, "--root", w[machine], "--remote", w.shared, "--check-touches", "--json", ...extra];
}

function recordClaim(w, machine, taskId, extra, result) {
  guard.claims.push({
    argv: claimArgv(w, machine, taskId, extra),
    remoteArg: result.remoteArg,
    remoteArgReal: result.remoteArgReal,
    remote: result.remoteArgReal,
    root: result.root,
    worldRoot: result.worldRoot,
    status: result.status,
    taskId,
  });
}

function spawnClaim(w, machine, taskId, { barrier = null, pushMode = "", extra = [] } = {}) {
  const argv = claimArgv(w, machine, taskId, extra);
  const remoteArg = argv[argv.indexOf("--remote") + 1];
  const remoteArgReal = realpathSync(remoteArg); // resolved while the world still exists
  const root = w[machine];
  const env = machineEnv(w, machine, {
    QUAY_CC_BARRIER: barrier ?? "",
    QUAY_CC_PUSH_MODE: pushMode,
  });
  return new Promise((resolvePromise) => {
    const child = spawn("bash", argv, { env, encoding: "utf8" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => {
      const result = { machine, taskId, status: code, stdout, stderr, remoteArg, remoteArgReal, root, worldRoot: w.root };
      try {
        recordClaim(w, machine, taskId, extra, result);
      } catch (_) {
        /* recording is best-effort bookkeeping, never the measurement itself */
      }
      resolvePromise(result);
    });
  });
}

/** Run one claim to completion (no barrier) and return its parsed report. */
async function claimOnce(w, machine, taskId, opts = {}) {
  return parseClaim(await spawnClaim(w, machine, taskId, opts));
}

/**
 * Parse the wrapper's stdout. In `--json` mode it is exactly ONE report line (the adapter owns the
 * marker publication too, so there is no second "marker outcome" line to reconcile).
 */
function parseClaim(result) {
  const lines = String(result.stdout).split("\n").map((s) => s.trim()).filter(Boolean);
  const reportLine = lines.find((l) => l.startsWith("{"));
  assert.ok(reportLine, `a --json claim must emit one report line (got ${JSON.stringify(result.stdout)})`);
  return { ...result, admission: JSON.parse(reportLine), lines };
}

function countMarkers(dir, prefix) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => f.startsWith(prefix)).length;
}

async function waitFor(predicate, label, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`barrier timeout: ${label}`);
}

/** The remote's refs, read through the fixture's bounded-retry path (no shim ⇒ no barrier).
 *  This is the ONE assertion the fork-exhaustion arm used to red on; it lives here so the AC2
 *  carrier arm can raise the identical text against a path that does not exist. */
function lsRemoteRefs(cwd, remote) {
  const r = gitAt(cwd, "ls-remote", "--heads", remote);
  assert.equal(r.status, 0, `ls-remote of the test remote must succeed: ${r.stderr}`);
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean).map((l) => l.split("\t")[1]);
}

function remoteRefs(w) {
  return lsRemoteRefs(w.a, w.shared);
}

function markerRefs(w) {
  return remoteRefs(w).filter((r) => r.startsWith("refs/heads/task/")).sort();
}

/** Decode the canonical claim-state ref (the ONE admission store), or null when it does not exist. */
function ledgerEntries(w) {
  const ref = remoteRefs(w).find((r) => r === CLAIM_LEDGER_REF);
  if (!ref) return null;
  const fetched = gitAt(w.a, "fetch", "-q", w.shared, CLAIM_LEDGER_REF);
  assert.equal(fetched.status, 0, `the canonical ref must be fetchable: ${fetched.stderr}`);
  const shown = gitAt(w.a, "show", `FETCH_HEAD:${CLAIM_LEDGER_FILE}`);
  assert.equal(shown.status, 0, `the ledger document must be readable: ${shown.stderr}`);
  return decodeLedger(shown.stdout);
}

function auditLines(w) {
  return readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
}

function ledgerPushes(w) {
  return auditLines(w).filter((l) => /^git push /.test(l) && l.includes(CLAIM_LEDGER_REF));
}

function markerPushes(w, taskId) {
  return auditLines(w).filter((l) => /^git push /.test(l) && l.includes(`refs/heads/task/${taskId}`));
}

/**
 * Run TWO claim processes whose DECISION windows provably overlap:
 *   1. both are parked at the snapshot read (barrier 1) → released together;
 *   2. both reads return → the parent records what each read and only THEN releases the pushes
 *      (barrier 2), so both decisions are made from the same old snapshot and only the CAS orders them.
 */
async function synchronizedClaims(w, label, left, right, opts = {}) {
  const barrierDir = join(w.root, `barrier-${label}`);
  mkdirSync(barrierDir, { recursive: true });
  const refsBefore = markerRefs(w); // task/* markers only — the fixture's own `master` is seeded
  const procs = [
    spawnClaim(w, left.machine, left.taskId, { barrier: barrierDir, ...opts }),
    spawnClaim(w, right.machine, right.taskId, { barrier: barrierDir, ...opts }),
  ];
  try {
    await waitFor(() => countMarkers(barrierDir, "ls-reached") >= 2, `${label}: both processes reach the snapshot read`);
    writeFileSync(join(barrierDir, "ls-go"), "");
    await waitFor(() => countMarkers(barrierDir, "ls-done") >= 2, `${label}: both snapshot reads return`);
    const reads = readdirSync(barrierDir)
      .filter((f) => /^ls-out\.\d+$/.test(f))
      .sort()
      .map((f) => readFileSync(join(barrierDir, f), "utf8"));
    const refsAfterReads = markerRefs(w);
    writeFileSync(join(barrierDir, "push-go"), "");
    const results = (await Promise.all(procs)).map(parseClaim);
    return { reads, refsBefore, refsAfterReads, refsAfter: markerRefs(w), results };
  } catch (err) {
    // Never leave a child parked on a barrier while the test fails.
    writeFileSync(join(barrierDir, "ls-go"), "");
    writeFileSync(join(barrierDir, "push-go"), "");
    await Promise.allSettled(procs);
    throw err;
  }
}

const admittedOf = (r) => (r.admission ? r.admission.admitted : null);
const verdictOf = (r) => (r.admission ? r.admission.verdict : `no-report(exit ${r.status})`);

// ── AC1: same task, overlapping distinct tasks, disjoint tasks, unset remote ─────────────────────

test("AC1 same-task: two synchronized claims of ONE task decide from the same old snapshot and admit exactly one", async () => {
  await withWorld("sametask", async (w) => {
    seedAndCloneB(w, { "conc-same": ["plugin/scripts/claim-task.ts"] });
    const o = await synchronizedClaims(w, "same", { machine: "a", taskId: "conc-same" }, { machine: "b", taskId: "conc-same" });

    // Both decisions came from the SAME old snapshot: each read saw no refs, and each admission
    // report's FIRST evaluation is bound to the absent canonical revision.
    for (const read of o.reads) assert.equal(read.trim(), "", "both processes read the same empty snapshot");
    assert.equal(o.reads.length, 2, "exactly one snapshot read per process before the pushes were released");
    for (const r of o.results) {
      assert.ok(r.admission, `every claim must emit an admission report: ${r.stdout}${r.stderr}`);
      assert.equal(r.admission.evaluations[0].revision, "", "the first evaluation must be bound to the ABSENT canonical ref");
      assert.deepEqual(r.admission.evaluations[0].peerIds, [], "the old snapshot holds no in-flight task");
    }
    assert.deepEqual(o.refsAfterReads, [], "nothing was written before both snapshot reads returned");

    // Exactly ONE admission: the canonical ref CAS orders the two, the loser re-reads and refuses.
    const admitted = o.results.filter((r) => admittedOf(r) === true);
    const refused = o.results.filter((r) => admittedOf(r) === false);
    assert.equal(admitted.length, 1, `exactly one claimant may be admitted (got ${JSON.stringify(o.results.map(verdictOf))})`);
    assert.equal(refused.length, 1);
    assert.equal(verdictOf(refused[0]), "already-claimed", "the loser is refused because the task IS in-flight");
    assert.match(refused[0].admission.reason, /conc-same/, "the refusal names the task it found in-flight");
    assert.equal(refused[0].status, 1);
    assert.equal(admitted[0].status, 0);
    assert.equal(admitted[0].admission.marker, "pushed", "the admitted claim publishes its marker");
    assert.equal(refused[0].admission.marker, "skipped", "the refused claim publishes nothing");

    // Exactly one marker and exactly one canonical entry.
    assert.deepEqual(markerRefs(w), ["refs/heads/task/conc-same"], "exactly one claim marker exists");
    assert.deepEqual((ledgerEntries(w) ?? []).map((e) => e.id), ["conc-same"], "exactly one admission in the canonical ref");
    assert.equal(ledgerPushes(w).length, 2, "two canonical-ref CAS attempts: one applied, the other refused as stale");
  });
});

test("AC1 overlapping distinct-Touches: the CAS loser re-reads the COMPLETE snapshot and re-evaluates Touches before refusing", async () => {
  await withWorld("overlap", async (w) => {
    seedAndCloneB(w, {
      "conc-alpha": ["plugin/scripts/claim-task.ts"],
      "conc-beta": ["plugin/scripts/claim-task.ts"], // same declared file ⇒ genuine Touches overlap
    });
    const o = await synchronizedClaims(w, "overlap", { machine: "a", taskId: "conc-alpha" }, { machine: "b", taskId: "conc-beta" });

    for (const read of o.reads) assert.equal(read.trim(), "", "both overlapping claims decide from the same empty snapshot");
    for (const r of o.results) assert.equal(r.admission.evaluations[0].revision, "", "first evaluation is bound to the absent canonical ref");
    assert.deepEqual(o.refsAfterReads, [], "no push before both snapshot reads returned");

    const winner = o.results.find((r) => admittedOf(r) === true);
    const loser = o.results.find((r) => admittedOf(r) === false);
    assert.ok(winner && loser, `exactly one must be admitted, one refused (got ${JSON.stringify(o.results.map(verdictOf))})`);
    assert.equal(verdictOf(loser), "touches-overlap", "the loser is refused for the RE-EVALUATED overlap, not for freshness");
    assert.match(loser.admission.reason, new RegExp(`in-flight task ${winner.taskId}`), "the refusal names the admission it now overlaps");

    // ── AC2 (first clause): the CAS conflict forced a FRESH COMPLETE snapshot + FULL re-evaluation
    assert.ok(loser.admission.cost.casMisses >= 1, `the loser's CAS must have been refused (got ${loser.admission.cost.casMisses})`);
    assert.equal(loser.admission.cost.snapshotReads, 2, "a CAS conflict re-reads the complete snapshot exactly once");
    assert.ok(loser.admission.evaluations.length >= 2, "the loser must have evaluated Touches twice");
    const [first, second] = loser.admission.evaluations;
    assert.equal(first.revision, "");
    assert.notEqual(second.revision, first.revision, "the re-read must observe a MOVED canonical revision");
    assert.deepEqual(second.peerIds, [winner.taskId], "the re-evaluation must run against the ENLARGED live admission set");
    assert.ok(second.expansions >= 1, `the Touches check must actually run on the re-evaluation (expansions=${second.expansions})`);
    assert.ok(loser.admission.snapshotViews.length >= 2, "every attempt's snapshot must be recorded");
    assert.deepEqual(loser.admission.snapshotViews[1].ledgerEntries, [winner.taskId], "the second view names the winner");
    assert.equal(loser.admission.cost.casAttempts, 1, "the loser attempts exactly ONE CAS — the refusal needs no second write");

    // One marker, one canonical entry carrying the winner's DECLARED Touches (what was evaluated).
    assert.deepEqual(markerRefs(w), [`refs/heads/task/${winner.taskId}`], "only the winner's marker exists");
    const entries = ledgerEntries(w);
    assert.deepEqual(entries.map((e) => e.id), [winner.taskId], "the canonical ref holds exactly the winner");
    assert.deepEqual(entries[0].touches, ["plugin/scripts/claim-task.ts"], "the admission records the declared Touches it evaluated");
    assert.equal(loser.status, 1);
    assert.equal(winner.status, 0);
    assert.equal(winner.admission.marker, "pushed");
  });
});

test("AC1 disjoint: a synchronized disjoint pair is BOTH admitted, the CAS loser retrying on a re-read", async () => {
  await withWorld("disjoint", async (w) => {
    seedAndCloneB(w, {
      "conc-delta": ["plugin/scripts/claim-task.sh"],
      "conc-epsilon": ["plugin/test/claim-protocol-concurrency.test.mjs"],
    });
    const o = await synchronizedClaims(w, "disjoint", { machine: "a", taskId: "conc-delta" }, { machine: "b", taskId: "conc-epsilon" });

    for (const read of o.reads) assert.equal(read.trim(), "", "both disjoint claims decide from the same empty snapshot");
    for (const r of o.results) assert.equal(r.admission.evaluations[0].revision, "", "first evaluation is bound to the absent canonical ref");

    assert.deepEqual(o.results.map(admittedOf).sort(), [true, true], `a disjoint pair must BOTH be admitted (got ${JSON.stringify(o.results.map(verdictOf))})`);
    assert.deepEqual(o.results.map((r) => r.status), [0, 0], "both claim scripts exit 0");
    assert.deepEqual(markerRefs(w), ["refs/heads/task/conc-delta", "refs/heads/task/conc-epsilon"], "both markers exist");

    const entries = ledgerEntries(w);
    assert.deepEqual(entries.map((e) => e.id), ["conc-delta", "conc-epsilon"], "both admissions are in the canonical ref");
    // Both decided from the same old snapshot, so exactly one of them MUST have lost the CAS and
    // retried: that retry is the serialization, not a failure.
    const retried = o.results.filter((r) => r.admission.cost.casMisses >= 1);
    assert.equal(retried.length, 1, "exactly one of the pair must have lost the first CAS");
    assert.equal(retried[0].admission.cost.snapshotReads, 2, "the loser re-read the complete snapshot before its successful CAS");
    assert.equal(retried[0].admission.evaluations.length, 2, "and re-evaluated Touches against the enlarged set");
    assert.deepEqual(retried[0].admission.evaluations[1].peerIds, [retried[0].taskId === "conc-delta" ? "conc-epsilon" : "conc-delta"]);
    assert.equal(retried[0].admission.evaluations[1].verdict, "claimable", "the re-evaluation still admits the disjoint candidate");
    assert.equal(ledgerPushes(w).length, 3, "two admissions + the one refused CAS from the synchronized window");
  });
});

test("AC1 unset-remote: the single-machine path is unchanged — exit 2, no claim, no remote contact", async () => {
  await withWorld("noremote", async (w) => {
    seedAndCloneB(w, { "conc-solo": ["plugin/scripts/claim-task.ts"] });
    const remoteOpsBefore = auditLines(w).filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length;
    const res = spawnSync("bash", [claimTaskSh, "conc-solo", "--root", w.a, "--check-touches"], {
      encoding: "utf8",
      env: (() => {
        const env = machineEnv(w, "a");
        delete env.QUAY_CC_BARRIER;
        delete env.QUAY_CC_PUSH_MODE;
        return env;
      })(),
    });
    assert.equal(res.status, 2, `an unset claim remote must exit 2 (got ${res.status}: ${res.stdout}${res.stderr})`);
    assert.match(res.stderr, /no claim remote/, "the cause must be named");
    assert.equal(
      auditLines(w).filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length,
      remoteOpsBefore,
      "no git remote command may run on the single-machine path",
    );
    assert.deepEqual(markerRefs(w), [], "nothing may be written to a remote");
    assert.ok(existsSync(join(w.a, "tasks", "conc-solo.md")), "the fixture task file exists — the refusal is not a missing-file path");
  });
});

// ── AC2: definite remote failure, ambiguous CAS reconciliation ──────────────────────────────────

test("AC2 definite remote failure: a REFUSAL distinct from a verdict, canonical state untouched, the next claim still works", async () => {
  await withWorld("definite", async (w) => {
    seedAndCloneB(w, {
      "conc-fail": ["plugin/scripts/claim-task.ts"],
      "conc-after": ["plugin/test/claim-protocol-concurrency.test.mjs"],
    });
    assert.equal(ledgerEntries(w), null, "the canonical ref does not exist yet");
    const failed = await claimOnce(w, "a", "conc-fail", { pushMode: "definite" });

    assert.equal(failed.status, 2, `a definite remote failure exits 2 (got ${failed.status}: ${failed.stdout}${failed.stderr})`);
    assert.equal(verdictOf(failed), "remote-failure", "the verdict is 'could not evaluate', NOT a refusal");
    assert.equal(failed.admission.definite, true, "the report must mark it as definite");
    assert.equal(failed.admission.admitted, false);
    assert.equal(failed.admission.marker, "skipped", "nothing may be published");
    assert.match(failed.admission.reason, /ref did not move|did not move|failed definitively/i, `the reason must say the ref did not move: ${failed.admission.reason}`);
    assert.match(failed.stderr, /remote-failure:/, "the cause must reach stderr");

    // State is untouched: no canonical entry, no marker.
    assert.equal(ledgerEntries(w), null, "a definite failure must not create the canonical ref");
    assert.deepEqual(markerRefs(w), [], "a definite failure must not create a marker");

    // And the store is not wedged: the SAME remote admits the other task right afterwards.
    const after = await claimOnce(w, "b", "conc-after");
    assert.equal(after.status, 0, `the remote must still admit claims (got ${after.status}: ${after.stdout}${after.stderr})`);
    assert.equal(admittedOf(after), true);
    assert.deepEqual((ledgerEntries(w) ?? []).map((e) => e.id), ["conc-after"], "the canonical ref holds only the successful admission");
  });
});

test("AC2 ambiguous CAS: an applied-but-unacknowledged write is reconciled from the canonical ref — one admission, one push, one marker", async () => {
  await withWorld("ambiguous", async (w) => {
    seedAndCloneB(w, { "conc-amb": ["plugin/scripts/claim-task.ts"] });
    const res = await claimOnce(w, "a", "conc-amb", { pushMode: "ambiguous" });

    assert.equal(res.status, 0, `an ambiguous-but-applied CAS must end admitted (got ${res.status}: ${res.stdout}${res.stderr})`);
    assert.equal(admittedOf(res), true, "the claim is admitted");
    assert.equal(res.admission.reconciled, true, "the report must mark the admission as RECONCILED, not directly applied");
    assert.deepEqual(res.admission.casOutcomes.map((c) => c.outcome), ["ambiguous"], "the transport result is recorded as ambiguous");
    assert.equal(res.admission.reconciliations.length, 1, "exactly one reconcile read must happen");
    assert.equal(res.admission.reconciliations[0].candidatePresent, true, "the reconcile read must have OBSERVED an entry for this task");
    assert.equal(res.admission.reconciliations[0].ours, true, "the admission must be reconciled as THIS write's, not merely as same-id");
    assert.equal(res.admission.cost.reconcileReads, 1);
    assert.equal(res.admission.cost.casAttempts, 1, "the ambiguous attempt must NOT be blindly retried");
    assert.equal(res.admission.cost.casMisses, 0, "an ambiguous result is not a miss");

    // The admission was observed before it was claimed — never an unobserved success.
    const observedRevision = res.admission.reconciliations[0].revision;
    assert.match(String(observedRevision), /^[0-9a-f]{40}$/, "the reconcile read must name the canonical commit it observed");
    assert.equal(res.admission.revision, observedRevision, "the reported revision IS the one that was read back");

    // No duplicate: one entry, one canonical push, one marker push.
    assert.deepEqual((ledgerEntries(w) ?? []).map((e) => e.id), ["conc-amb"], "exactly one admission — the CAS was not duplicated");
    assert.equal(ledgerPushes(w).length, 1, "exactly ONE canonical-ref push was attempted");
    assert.equal(markerPushes(w, "conc-amb").length, 1, "exactly ONE marker push");
    assert.equal(res.admission.marker, "pushed");

    // A second claimant (the other machine) now sees it and is refused: the reconciled state is real.
    const second = await claimOnce(w, "b", "conc-amb");
    assert.equal(second.status, 1);
    assert.equal(verdictOf(second), "already-claimed", "the reconciled admission blocks a second claim of the same task");
  });
});

// ── AC3: the conformance harness uses ONLY test-created temporary bare remotes ───────────────────

test("AC3 isolation: every remote touched is a bare repo this test created under os.tmpdir(); the guard can fail", async () => {
  // SELF-CONTAINED (not order-dependent): this criterion builds its OWN world and runs a real claim
  // against it, so a name-pattern run that reaches only this test measures the same thing the full
  // file run does. The assertions then cover that world directly AND the union this file recorded.
  await withWorld("isolate", async (w) => {
    seedAndCloneB(w, { "conc-iso": ["plugin/scripts/claim-task.ts"] });
    const claim = await claimOnce(w, "a", "conc-iso");
    assert.equal(claim.status, 0, `the isolated claim must succeed: ${claim.stdout}${claim.stderr}`);
    assert.equal(claim.remoteArgReal, w.sharedReal, "the claim's --remote must resolve to THIS test-created bare repo");
    assert.ok(claim.remoteArgReal.startsWith(TMP_REAL + sep), "and it must live under os.tmpdir()");
    assert.ok(claim.remoteArgReal.startsWith(w.root + sep), "and inside this test's own world");
    assert.equal(gitAt(w.sharedReal, "rev-parse", "--is-bare-repository").stdout.trim(), "true");
    const lines = readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
    assert.deepEqual(lines.filter((l) => l.startsWith("violation:")), [], "zero remote-scope violations in this world");
    assert.ok(
      lines.filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length >= 2,
      "the shim must have mediated this world's remote commands (non-vacuity)",
    );
    assert.deepEqual(markerRefs(w), ["refs/heads/task/conc-iso"], "the only ref written is this world's own claim marker");
  });

  // Production remotes configured in THIS checkout, if any, must never be named by any claim run.
  const remoteOut = gitAt(repoRoot, "remote", "-v").stdout;
  const productionUrls = remoteOut.split("\n").map((l) => l.trim().split(/\s+/)[1]).filter(Boolean);

  assert.ok(guard.worlds.length >= 1, `the guard must cover every world this file built (got ${guard.worlds.length})`);
  assert.ok(guard.claims.length >= 1, `every claim process must be recorded (got ${guard.claims.length})`);
  for (const world of guard.worlds) {
    assert.ok(world.shared.startsWith(TMP_REAL + sep), `the remote must live under os.tmpdir(): ${world.shared}`);
    assert.ok(world.root.startsWith(TMP_REAL + sep), `the world root must live under os.tmpdir(): ${world.root}`);
    assert.equal(world.bare, "true", `the remote must be a BARE repo this test created: ${world.shared}`);
    assert.deepEqual(world.violations, [], `the git shim must report zero remote-scope violations: ${JSON.stringify(world.violations)}`);
    if (world.claims > 0) {
      assert.ok(world.guardable >= 2, `a world with claims must have mediated remote commands (got ${world.guardable} for ${world.claims} claim(s))`);
    } else {
      // The unset-remote world: the single-machine path must touch NO remote at all.
      assert.equal(world.guardable, 0, `a world with no remote-touching claim must show zero remote commands (got ${world.guardable})`);
    }
  }
  for (const c of guard.claims) {
    assert.equal(c.remoteArgReal, c.remote, "the --remote argument must resolve to the recorded temp bare repo");
    assert.ok(c.remote.startsWith(TMP_REAL + sep), `every --remote must be under os.tmpdir() (${c.remote})`);
    assert.ok(c.remote.endsWith(".git"), `every --remote must be a bare repo path (${c.remote})`);
    assert.ok(c.remote.startsWith(c.worldRoot + sep), `every --remote must live inside its own test-created world (${c.remote} vs ${c.worldRoot})`);
    assert.ok(c.root.startsWith(TMP_REAL + sep), `every --root must be a temp machine clone (${c.root})`);
    assert.equal(remoteOut.includes(c.remote), false, "a production remote URL must never appear in a claim argv");
    for (const url of productionUrls) {
      assert.equal(String(c.remote).includes(url), false, `a configured production remote must never be named (${url})`);
    }
    assert.equal(c.argv.includes("--reclaim"), false, "no reclaim path may run here");
    assert.equal(c.argv.includes("--status"), false, "no status probe may run here");
  }
  // The release path EXISTS (so "never invoked" is a real property) and was never spawned.
  assert.ok(existsSync(releaseTaskSh), "the release path exists — the guard is not vacuous");
  assert.ok(existsSync(claimTaskTs), "the admission adapter exists");
  assert.equal(/release-task|--reclaim/.test(guard.claims.map((c) => c.argv.join(" ")).join(" ")), false);

  // NEGATIVE CONTROL (hard rule 4): the guard must be able to FAIL. A second bare repo, created by
  // this test under the same temp root but NOT the allowed remote, is refused with exit 97 and a
  // recorded violation, and nothing is written to it.
  const decoyRoot = makeTmp("decoy");
  try {
    const decoy = join(decoyRoot, "decoy.git");
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", decoy).status, 0);
    const allowedElsewhere = join(decoyRoot, "allowed-elsewhere.git");
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", allowedElsewhere).status, 0);
    const decoyAudit = join(decoyRoot, "audit.log");
    writeFileSync(decoyAudit, "");
    const shimDir = join(decoyRoot, "shim-bin");
    mkdirSync(shimDir, { recursive: true });
    writeFileSync(join(shimDir, "git"), shimSource(REAL_GIT, realpathSync(allowedElsewhere), decoyAudit), "utf8");
    chmodSync(join(shimDir, "git"), 0o755);
    const env = { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, QUAY_CC_BARRIER: "", QUAY_CC_PUSH_MODE: "" };
    delete env.QUAY_CLAIM_REMOTE;
    const refused = gitSyncRetrying(decoyRoot, ["ls-remote", "--heads", decoy, "refs/heads/task/*"], { env });
    assert.equal(refused.status, 97, `the shim must refuse a non-allowed remote (exit 97); got ${refused.status}: ${refused.stderr}`);
    const violations = readFileSync(decoyAudit, "utf8").split("\n").filter((l) => l.startsWith("violation:"));
    assert.equal(violations.length, 1, "the refusal must be recorded as a violation");
    assert.match(violations[0], /outside the test-created bare repo/);
    const refsInDecoy = gitAt(decoy, "for-each-ref").stdout.trim();
    assert.equal(refsInDecoy, "", "the refused command must not have written anything to the decoy repo");
  } finally {
    cleanup(decoyRoot);
  }

  // REPORT (printed, and asserted, so the evidence is legible outside the assertion messages).
  const lines = [
    `REPORT admission-boundary: canonical-ref=${CLAIM_LEDGER_REF} policy=expected-old-OID CAS + complete-snapshot/Touches re-evaluation after every conflict`,
    `REPORT worlds: ${guard.worlds.map((g) => `${g.shared}(bare=${g.bare},guarded=${g.guardable},violations=${g.violations.length})`).join(" | ")}`,
    `REPORT claims: ${guard.claims.length} processes, every --remote under ${TMP_REAL}, production-remotes-named=0`,
    `REPORT arms: same-task/overlap/disjoint synchronized (one admission / one admission + full re-evaluation / both admitted), definite remote failure (exit 2, state untouched), ambiguous CAS (reconciled, 1 ledger push, 1 marker push), unset-remote unchanged (exit 2, no remote contact)`,
    `REPORT guard-negative-control: a second test-created bare repo that is NOT the allowed remote is refused (exit 97) and recorded`,
    // The fork-exhaustion retry says out loud whether it fired. A NON-zero count is the only way this
    // line reads anything but 0, so 0 is "the condition did not occur", not "the retry is healthy"
    // (hard rule 4: a reading that cannot take false is not a measurement — the negative-control arms
    // below are what prove the path can fail).
    `REPORT fork-retry: ${(() => {
      const r = forkRetryReadout();
      return `policy=${r.policy} attempts-max=${r.maxAttempts} retried=${r.retried} attempts-run=${r.attempts}`;
    })()}`,
  ];
  for (const line of lines) console.log(line);
  const text = lines.join("\n");
  assert.match(text, /REPORT admission-boundary: canonical-ref=refs\/heads\/quay\/claim-ledger policy=expected-old-OID CAS/);
  assert.match(text, /REPORT claims: \d+ processes, every --remote under \//);
  assert.match(text, /REPORT guard-negative-control: a second test-created bare repo/);
  assert.match(text, /REPORT fork-retry: policy=(?:fork-only|retry-everything) attempts-max=\d+ retried=\d+ attempts-run=\d+/);
});

// ── AC2/AC3: the retry path must not be able to turn a REAL error into a pass ────────────────────

/** The CI reading this task was filed on, verbatim (the signature the predicate must match). */
const CI_FORK_EAGAIN_STDERR =
  "error: cannot fork() for git-upload-pack '/…/shared.git': Resource temporarily unavailable\nfatal: Could not read from remote repository.\n";

/**
 * AC1 POSITIVE CONTROL (hard rule 4推论三): without it, "0 hits in 20 runs" would be indistinguishable
 * from "the retry never fires" — the retry could be dead code and the reading would still be green.
 * Three scripted attempts through the SHIPPED policy:
 *   ① the exact CI signature twice, then a success ⇒ the call ends green at attempt 3;
 *   ② the same signature always            ⇒ the budget ENDS the loop, the LAST REAL FAILURE is
 *                                            returned (status 128, stderr intact) — never a
 *                                            manufactured success;
 *   ③ the launcher-never-ran shape         ⇒ classified too (`error.code === "EAGAIN"`, status null).
 */
test("AC1 positive control: the CI's fork-exhaustion signature is retried within a bound, and exhaustion is not a success", () => {
  const signature = () => ({ status: 128, stdout: "", stderr: CI_FORK_EAGAIN_STDERR, error: null });
  const ok = () => ({ status: 0, stdout: "refs/heads/task/x\n", stderr: "", error: null });

  // ① retried until the fork succeeds, within the budget.
  const script = [signature(), signature(), ok()];
  let calls = 0;
  const recovered = gitSyncRetrying(process.cwd(), ["ls-remote", "--heads", "/x"], {
    attempt: () => script[calls++],
  });
  assert.equal(calls, 3, `the CI signature must be RETRIED until the fork succeeds (attempts run: ${calls})`);
  assert.equal(recovered.status, 0, "the recovered call succeeds");
  assert.equal(recovered.attempts, 3, "and reports how many attempts it cost");

  // ② the budget is a cap: exhaustion returns the last REAL failure, unchanged.
  let exhaustedCalls = 0;
  const exhausted = gitSyncRetrying(process.cwd(), ["ls-remote", "--heads", "/x"], {
    attempt: () => {
      exhaustedCalls += 1;
      return signature();
    },
  });
  assert.equal(exhaustedCalls, FORK_RETRY_MAX_ATTEMPTS, `the budget must be exactly ${FORK_RETRY_MAX_ATTEMPTS} attempts (ran ${exhaustedCalls})`);
  assert.equal(exhausted.status, 128, `an exhausted budget must return the real failure, not a success (got ${exhausted.status})`);
  assert.match(exhausted.stderr, /cannot fork\(\)/, "and the host's own message must survive to the assertion message");

  // ③ the launcher-never-ran shape is the same class.
  assert.equal(isForkExhaustion({ status: null, stderr: "", error: { code: "EAGAIN" } }), true, "a spawn-level EAGAIN is fork exhaustion");
  // …and the deterministic shapes are NOT.
  assert.equal(isForkExhaustion({ status: 128, stderr: "fatal: '/nope' does not appear to be a git repository\n", error: null }), false, "a missing remote is not retried");
  assert.equal(isForkExhaustion({ status: 97, stderr: "violation: non-local remote\n", error: null }), false, "the shim's refusal is not retried");
  assert.equal(isForkExhaustion({ status: 0, stderr: "", error: null }), false, "a success is not retried");
});

/**
 * AC2 + AC4, and the arm that stays on: a DETERMINISTIC git failure (a remote that does not exist)
 * consuming the retry budget must still surface — on the FIRST attempt, unchanged, with the fixture's
 * own `ls-remote of the test remote must succeed` text. This is the property AC1's 20-run reading
 * depends on: if the path could swallow a genuine error, "0 hits" would be an echo, not a measurement
 * (hard rule 4推论三), and a host that truly cannot fork would be reported as a healthy remote.
 */
test("AC2 negative control: a deterministic git error is never retried into a pass", () => {
  const root = makeTmp("negctl-invariant");
  try {
    const missing = join(root, "no-such-remote.git"); // never created: the error is genuine
    const r = gitSyncRetrying(root, ["ls-remote", "--heads", missing]);
    assert.notEqual(r.status, 0, `a missing remote must SURFACE as a failure (got status 0, stdout ${JSON.stringify(r.stdout)})`);
    assert.equal(r.attempts, 1, `a deterministic error must not consume the retry budget (attempts=${r.attempts})`);
    assert.match(String(r.stderr), /(?:does not appear to be a git repository|Could not read from remote)/i, `the failure must name its real cause (stderr ${JSON.stringify(r.stderr)})`);

    // The same path, raised through the fixture's OWN assertion: the text must survive verbatim.
    assert.throws(
      () => lsRemoteRefs(root, missing),
      /ls-remote of the test remote must succeed/,
      "the fixture's own assertion must still fire on a genuine error",
    );
  } finally {
    cleanup(root);
  }
});

/**
 * AC2/AC3 CARRIER (seam-gated, skipped in every normal run). It is the fixture's own `ls-remote`
 * assertion — the one that reds under host fork exhaustion — pointed at a path that does NOT exist:
 *   shipped predicate  ⇒ the error is not retryable ⇒ the assertion fires ⇒ RED (AC2's reading);
 *   widened predicate  ⇒ {@link RETRY_EVERYTHING_POLICY} admits the call ⇒ the assertion passes
 *   ⇒ GREEN (AC3's reading: the widening turns the control green, which is exactly how the control
 *   shows it can tell the two predicates apart);
 *   restored           ⇒ RED again.
 */
test(
  "AC2 negative control (carrier): the fixture's ls-remote assertion on a genuine error",
  {
    skip:
      (process.env.QUAY_CC_NEGCTL_REMOTE ?? "") === ""
        ? "AC2/AC3 carrier — set QUAY_CC_NEGCTL_REMOTE=<a path that does not exist> to run it"
        : false,
  },
  () => {
    const root = makeTmp("negctl-carrier");
    try {
      const target = process.env.QUAY_CC_NEGCTL_REMOTE;
      assert.ok(!existsSync(target), `the carrier's target must NOT exist, or the error would not be genuine (${target})`);
      // ⛔ THE FIXTURE'S OWN ASSERTION — its red/green is the reading.
      lsRemoteRefs(root, target);
    } finally {
      cleanup(root);
    }
  },
);

// @test-group engine
// gap-claim-overlap-race-reproduction — the OVERLAP ADMISSION window of the explicit shared-remote
// claim protocol (`plugin/scripts/claim-task.sh` + `claim-task.ts`).
//
// WHAT THIS FILE PINS NOW. It originally REPRODUCED the defect: admission was "snapshot the shared
// remote's `task/*` refs → run the Touches-overlap check against that snapshot → push a distinct
// `task/<id>` marker", and because the marker push is an atomic compare-and-swap *per ref*, two
// DISTINCT task ids never contended — two claims decided from the same pre-push snapshot were BOTH
// admitted despite overlapping `## Touches`. Since gap-claim-atomic-admission the admission boundary
// is ONE canonical ref (`refs/heads/quay/claim-ledger`) written with an expected-old-OID CAS, so the
// same synchronized interleaving now admits exactly ONE of the pair: the other's CAS misses, it
// re-reads the complete snapshot and refuses on the RE-EVALUATED Touches. This harness asserts the
// closed window (the same scenario the defect was measured in), not the defect.
//
// DETERMINISM, NOT LUCK: the harness runs the REAL claim script end-to-end against disposable local
// bare repositories, but a `git` shim on PATH holds each process at two barriers — (1) after it is
// about to read the snapshot, released only once BOTH processes have reached it, and (2) after its
// decision, released only once BOTH snapshot reads have completed and the parent has recorded the
// snapshot revision. The interleaving that is a millisecond race in production is thus made
// deterministic here, so the test is evidence rather than a flake.
//
// CONTROLS (DoD): a disjoint-Touches pair is still BOTH admitted (the boundary is not simply
// serializing everything), and a same-task pair admits exactly ONE claimant. The precise per-attempt
// trace (each re-read revision, each re-evaluated peer set, the CAS outcomes, the transport-failure
// and ambiguous-response arms) lives in plugin/test/claim-protocol-concurrency.test.mjs.
//
// ISOLATION (AC2): every remote the harness uses is a bare repo the test itself created under
// `os.tmpdir()`; the shim refuses (exit 97) any `ls-remote`/`push` whose remote resolves anywhere
// else, and the guard test is exercised by a negative control (a real bare repo under the same temp
// root that is NOT the allowed one). No configured production remote is ever named, and no
// release/reclaim path is invoked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { CLAIM_LEDGER_FILE, CLAIM_LEDGER_REF, decodeLedger } from "../scripts/claim-task.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTaskSh = join(repoRoot, "plugin", "scripts", "claim-task.sh");
const claimTaskTs = join(repoRoot, "plugin", "scripts", "claim-task.ts");
const releaseTaskSh = join(repoRoot, "plugin", "scripts", "release-task.sh");

// Real git, resolved ONCE before any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim is installed (got '${REAL_GIT}')`);
const TMP_REAL = realpathSync(tmpdir());

// ── shared run records (asserted by the AC2 guard test and printed by the report test) ─────────────
const guard = {
  worlds: [],      // one entry per world: { root, shared, bare, shimLsRemote, shimPush, violations }
  invocations: [], // one entry per claim-script process actually spawned
  decisions: [],   // one entry per observed claim decision (the report's per-outcome record)
};

function sha256Short(text) {
  return `sha256:${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
}

// ── world construction ──────────────────────────────────────────────────────────────────────────────

function cleanup(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

function makeTmp(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), `claim-race-${prefix}-`)));
}

// Per-path HOME isolation (the two "machines" must not share a global git config, which a runner
// can install — commit.gpgsign, core.hooksPath, url rewrites — turning them into one host).
const homeByPath = new Map();

function hostEnv(cwd, extra = {}) {
  const home = homeByPath.get(cwd);
  const env = { ...process.env, ...(extra) };
  if (home) {
    env.HOME = home;
    env.GIT_CONFIG_GLOBAL = join(home, ".gitconfig");
    env.GIT_CONFIG_SYSTEM = "/dev/null";
    env.XDG_CONFIG_HOME = join(home, ".config");
  }
  delete env.QUAY_CLAIM_REMOTE; // the claim remote is always explicit in this harness
  return env;
}

/** git against any path of a world (world root / shared bare / machine clone), HOME-isolated. */
function gitAt(cwd, ...args) {
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: hostEnv(cwd) });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function writeTask(dir, id, touchesLines) {
  mkdirSync(join(dir, "tasks"), { recursive: true });
  const body = `---\nid: ${id}\nstatus: ready\n---\n\n## Touches\n\n${touchesLines.map((t) => `- ${t}`).join("\n")}\n`;
  writeFileSync(join(dir, "tasks", `${id}.md`), body, "utf8");
}

/**
 * Build one isolated world: a bare "shared" repo plus two clone "machines" with their own HOME.
 * Each machine gets an isolated HOME/XDG (a runner-provided global git config — gpgsign, hooksPath,
 * url rewrite — must not turn the two machines into one host) and the shared repo is a path the
 * test itself created under os.tmpdir().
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
  const shimDir = join(root, "shim-bin");
  mkdirSync(shimDir, { recursive: true });
  const auditFile = join(root, "git-guard-audit.log");
  writeFileSync(auditFile, "");
  homeByPath.set(root, homes.a);
  homeByPath.set(shared, homes.a);
  homeByPath.set(a, homes.a);
  homeByPath.set(b, homes.b);

  assert.equal(gitAt(root, "init", "-q", "--bare", shared).status, 0, "the test must create its own bare remote");
  assert.equal(gitAt(root, "clone", "-q", shared, a).status, 0);
  for (const m of [a]) {
    gitAt(m, "config", "user.name", "machine-a");
    gitAt(m, "config", "user.email", "a@example.com");
  }
  const w = { root, shared, sharedReal: realpathSync(shared), a, b, homes, shimDir, auditFile };

  // The git shim: remote-identity guard + the two deterministic barriers.
  const shim = join(shimDir, "git");
  writeFileSync(shim, shimSource(REAL_GIT, w.sharedReal, auditFile), "utf8");
  chmodSync(shim, 0o755);
  return w;
}

/** Seed the task board in machine A, publish it, then clone machine B (both machines see it). */
function seedAndCloneB(w, tasks) {
  for (const [id, touches] of Object.entries(tasks)) writeTask(w.a, id, touches);
  assert.equal(gitAt(w.a, "add", "-A").status, 0);
  assert.equal(gitAt(w.a, "commit", "-q", "-m", "seed task board").status, 0, "seed commit must succeed");
  assert.equal(gitAt(w.a, "push", "-q", "origin", "HEAD:master").status, 0, "seed push must succeed");
  assert.equal(gitAt(w.root, "clone", "-q", w.shared, w.b).status, 0, "clone machine B");
  gitAt(w.b, "config", "user.name", "machine-b");
  gitAt(w.b, "config", "user.email", "b@example.com");
}

// ── git invocation with per-machine HOME isolation ─────────────────────────────────────────────────

/** The env handed to a claim process: the machine's HOME + the shim first on PATH + race controls. */
function machineEnv(w, machine, extra = {}) {
  const home = w.homes[machine];
  return hostEnv(w[machine], {
    PATH: `${w.shimDir}:${process.env.PATH}`,
    QUAY_RACE_ALLOWED: w.sharedReal,
    QUAY_RACE_AUDIT: w.auditFile,
    QUAY_RACE_BARRIER: "",
    ...extra,
    HOME: home,
  });
}

/** git inside a machine clone, with that machine's isolated HOME. */
function gitIn(w, machine, ...args) {
  return gitAt(w[machine], ...args);
}

function lsRemoteTaskRefs(w) {
  const r = gitIn(w, "a", "ls-remote", "--heads", w.shared, "refs/heads/task/*");
  assert.equal(r.status, 0, `ls-remote of the test remote must succeed: ${r.stderr}`);
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
}

function lsRemoteSharedHead(w) {
  const r = gitIn(w, "a", "ls-remote", w.shared, "refs/heads/master");
  assert.equal(r.status, 0, r.stderr);
  return (r.stdout.split("\t")[0] || "").trim();
}

/**
 * Decode the canonical claim-state ref (`refs/heads/quay/claim-ledger`) from the test-created shared
 * repo — the post-race reading of the ONE admission store. Read through machine A; the test's own git
 * calls bypass the shim (no barrier), so this can never perturb a synchronized window.
 */
function readLedgerEntries(w) {
  const ls = gitIn(w, "a", "ls-remote", "--heads", w.shared, CLAIM_LEDGER_REF);
  assert.equal(ls.status, 0, ls.stderr);
  const sha = (ls.stdout.split("\t")[0] || "").trim();
  assert.match(sha, /^[0-9a-f]{40}$/, `the canonical claim-state ref must exist (got '${sha}')`);
  assert.equal(gitIn(w, "a", "fetch", "-q", w.shared, CLAIM_LEDGER_REF).status, 0, "the canonical ref must be fetchable");
  const shown = gitIn(w, "a", "show", `FETCH_HEAD:${CLAIM_LEDGER_FILE}`);
  assert.equal(shown.status, 0, `the ledger document must be readable: ${shown.stderr}`);
  return decodeLedger(shown.stdout);
}

// ── the git shim ───────────────────────────────────────────────────────────────────────────────────

function shq(p) {
  return `'${String(p).replace(/'/g, `'\\''`)}'`;
}

/**
 * Bash source of the PATH `git` shim. Two responsibilities, both mechanical:
 *  1. GUARD: every `ls-remote` / `push` remote must resolve to the test-created bare repo; anything
 *     else (a network URL, a production path, a *different* temp repo) is exit 97 + an audit line.
 *  2. BARRIER: `ls-remote` is released only when the parent sees BOTH processes waiting; `push` only
 *     when the parent has released after BOTH snapshot reads returned. That is what turns the
 *     production race into a deterministic same-snapshot decision window.
 */
function shimSource(realGit, sharedReal, auditFile) {
  return `#!/usr/bin/env bash
set -uo pipefail
REAL_GIT=${shq(realGit)}
ALLOWED=${shq(sharedReal)}
AUDIT=${shq(auditFile)}
B="\${QUAY_RACE_BARRIER:-}"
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
if [ "$sub" = "ls-remote" ] || [ "$sub" = "push" ]; then
  j=$((subidx+1)); remote=""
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
    echo "violation: $sub remote outside the test-created temp bare repo: '$remote' -> '$cand' (allowed '$ALLOWED')" >> "$AUDIT"
    exit 97
  fi
  echo "shim $sub $cand" >> "$AUDIT"
  if [ "$sub" = "ls-remote" ] && [ -n "$B" ]; then
    touch "$B/ls-reached.$$"
    n=0
    while [ ! -e "$B/ls-go" ]; do n=$((n+1)); if [ "$n" -gt 1500 ]; then echo "violation: barrier timeout (ls-go)" >> "$AUDIT"; exit 98; fi; sleep 0.02; done
    "$REAL_GIT" "$@" > "$B/ls-out.$$"
    rc=$?
    touch "$B/ls-done.$$"
    cat "$B/ls-out.$$"
    exit "$rc"
  fi
  if [ "$sub" = "push" ] && [ -n "$B" ]; then
    touch "$B/push-reached.$$"
    n=0
    while [ ! -e "$B/push-go" ]; do n=$((n+1)); if [ "$n" -gt 1500 ]; then echo "violation: barrier timeout (push-go)" >> "$AUDIT"; exit 98; fi; sleep 0.02; done
  fi
fi
exec "$REAL_GIT" "$@"
`;
}

// ── the claim processes ───────────────────────────────────────────────────────────────────────────

function spawnClaim(w, machine, taskId, { barrier = null } = {}) {
  const argv = [claimTaskSh, taskId, "--root", w[machine], "--remote", w.shared, "--check-touches"];
  const env = machineEnv(w, machine, { QUAY_RACE_BARRIER: barrier ?? "" });
  // AC2: the guard must be able to FAIL, so the identity of every remote is recorded at spawn time.
  const remoteArg = argv[argv.indexOf("--remote") + 1];
  assert.equal(realpathSync(remoteArg), w.sharedReal, "the --remote argument must resolve to the test-created bare repo");
  assert.ok(w.sharedReal.startsWith(w.root + sep), `the claim remote must live inside the test temp root (${w.sharedReal})`);
  assert.ok(w.sharedReal.startsWith(TMP_REAL + sep), `the claim remote must live under os.tmpdir() (${w.sharedReal})`);
  guard.invocations.push({
    script: basename(claimTaskSh),
    machine,
    task: taskId,
    root: w.root,
    remote: w.sharedReal,
    remoteArgReal: realpathSync(remoteArg),
    argv: argv.slice(),
    shimDir: w.shimDir,
    pathFirst: env.PATH.split(":")[0],
    quayClaimRemoteEnv: env.QUAY_CLAIM_REMOTE,
  });
  return new Promise((resolvePromise) => {
    const child = spawn("bash", argv, { env, encoding: "utf8" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolvePromise({ machine, task: taskId, status: code, stdout, stderr }));
  });
}

function countMarkers(dir, prefix) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => f.startsWith(prefix)).length;
}

async function waitFor(predicate, label, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`barrier timeout: ${label}`);
}

function verdictOf(r) {
  const text = `${r.stdout}${r.stderr}`;
  if (/already-claimed:/.test(text)) return "already-claimed";
  if (/touches-overlap:/.test(text)) return "touches-overlap";
  if (/claimed:/.test(text)) return "claimed";
  return `exit-${r.status}`;
}

function reasonOf(r) {
  const line = `${r.stdout}${r.stderr}`.split("\n").map((s) => s.trim()).filter(Boolean).pop() || "";
  return line.replace(/^task\/[^\s:]+ /, "");
}

/**
 * Run two claim processes whose decision windows are FORCED to overlap:
 *   1. both reach the snapshot read (barrier 1)  → released only after BOTH are there;
 *   2. both snapshot reads return                → the parent records the exact snapshot revision;
 *   3. both decisions are computed from that snapshot, and only then are pushes released (barrier 2).
 * Returns the two process results, the shared snapshot revision, and what each read saw.
 */
async function synchronizedClaims(w, label, aTask, bTask) {
  const barrier = join(w.root, `barrier-${label}`);
  mkdirSync(barrier, { recursive: true });
  const snapshotBefore = lsRemoteTaskRefs(w);
  const sharedHead = lsRemoteSharedHead(w);
  const procs = [spawnClaim(w, "a", aTask, { barrier }), spawnClaim(w, "b", bTask, { barrier })];
  try {
    await waitFor(() => countMarkers(barrier, "ls-reached") >= 2, `${label}: both processes reach the snapshot read`);
    writeFileSync(join(barrier, "ls-go"), "");
    await waitFor(() => countMarkers(barrier, "ls-done") >= 2, `${label}: both snapshot reads complete`);
    const reads = readdirSync(barrier)
      .filter((f) => /^ls-out\.\d+$/.test(f))
      .sort()
      .map((f) => readFileSync(join(barrier, f), "utf8"));
    const snapshotAfterReads = lsRemoteTaskRefs(w);
    writeFileSync(join(barrier, "push-go"), "");
    const results = await Promise.all(procs);
    const refsAfter = lsRemoteTaskRefs(w);
    return {
      barrier,
      snapshotRevision: sha256Short(snapshotBefore.join("\n")),
      sharedHead,
      snapshotBefore,
      snapshotAfterReads,
      reads,
      results,
      refsAfter,
    };
  } catch (err) {
    // Never leave a child parked on a barrier when the test is already failing.
    writeFileSync(join(barrier, "ls-go"), "");
    writeFileSync(join(barrier, "push-go"), "");
    await Promise.allSettled(procs);
    throw err;
  }
}

/** Flush the shim audit for a world into the shared guard record (before the world is deleted). */
function flushGuard(w) {
  const lines = readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
  const violations = lines.filter((l) => l.startsWith("violation:"));
  guard.worlds.push({
    root: w.root,
    shared: w.sharedReal,
    bare: spawnSync("git", ["-C", w.sharedReal, "rev-parse", "--is-bare-repository"], { encoding: "utf8" }).stdout.trim(),
    shimLsRemote: lines.filter((l) => l.startsWith("shim ls-remote ")).length,
    shimPush: lines.filter((l) => l.startsWith("shim push ")).length,
    violations,
  });
}

function recordDecisions(caseName, out) {
  for (const r of out.results) {
    guard.decisions.push({
      case: caseName,
      machine: r.machine,
      task: r.task,
      snapshotRevision: out.snapshotRevision,
      verdict: verdictOf(r),
      exit: r.status,
      reason: reasonOf(r),
    });
  }
}

// ── AC1: the synchronized old-snapshot overlapping distinct-task case ─────────────────────────────

/** Build, exercise, flush the audit, then delete a world — in that order, even on failure. */
async function withWorld(prefix, fn) {
  const w = makeWorld(prefix);
  try {
    await fn(w);
  } finally {
    try { flushGuard(w); } catch (_) { /* the audit is best-effort once the test already failed */ }
    cleanup(w.root);
  }
}

test("AC1: two DISTINCT tasks with overlapping ## Touches, decided from the SAME old snapshot, admit exactly ONE (the canonical-ref CAS serializes them)", async () => {
  await withWorld("overlap", async (w) => {
    seedAndCloneB(w, {
      "race-alpha": ["plugin/scripts/claim-task.ts"],
      "race-beta": ["plugin/scripts/claim-task.ts"], // same file ⇒ overlapping Touches
    });

    const o = await synchronizedClaims(w, "overlap", "race-alpha", "race-beta");
    recordDecisions("overlap-old-snapshot", o);

    // Both decisions came from the same EMPTY snapshot: prove it from what each process read.
    assert.deepEqual(o.snapshotBefore, [], "the shared remote starts with no task/* claim refs");
    assert.deepEqual(o.snapshotAfterReads, [], "no push happens before both snapshot reads return");
    for (const read of o.reads) {
      assert.equal(read.trim(), "", `each claim process read the same empty snapshot (got ${JSON.stringify(read)})`);
    }
    assert.equal(o.reads.length, 2, "both claim processes performed exactly one snapshot read each");

    // THE FIXED WINDOW: the pair cannot both be admitted. One CAS on the canonical ref wins; the
    // other misses, re-reads the COMPLETE snapshot and refuses on the RE-EVALUATED Touches.
    const verdicts = o.results.map(verdictOf).sort();
    const statuses = o.results.map((r) => r.status).sort();
    assert.deepEqual(verdicts, ["claimed", "touches-overlap"], `exactly one of the overlapping pair may be admitted (got ${JSON.stringify(verdicts)})`);
    assert.deepEqual(statuses, [0, 1], "the admitted claim exits 0, the refused one exits 1");
    const winnerTask = o.results.find((r) => verdictOf(r) === "claimed").task;
    const loser = o.results.find((r) => verdictOf(r) === "touches-overlap");
    assert.match(`${loser.stdout}${loser.stderr}`, new RegExp(`touches overlap in-flight task ${winnerTask}`), "the refusal must name the admission it now overlaps");

    // Exactly ONE claim marker exists, and the canonical ref holds exactly that one admission.
    const refs = o.refsAfter.map((l) => l.split("\t")[1]);
    assert.deepEqual(refs.sort(), [`refs/heads/task/${winnerTask}`], "only the admitted claim's marker exists on the remote");
    const ledger = readLedgerEntries(w);
    assert.deepEqual(ledger.map((e) => e.id), [winnerTask], "the canonical claim-state ref must hold exactly the admitted task");

    // The refusal was NOT decided from the stale snapshot: at least one process re-read it after its
    // CAS was rejected (the precise per-attempt re-read + re-evaluation trace is asserted in
    // plugin/test/claim-protocol-concurrency.test.mjs).
    const shimLs = readFileSync(w.auditFile, "utf8").split("\n").filter((l) => l.startsWith("shim ls-remote "));
    assert.ok(shimLs.length >= 3, `the CAS loser must re-read the complete snapshot (got ${shimLs.length} snapshot reads)`);

    // The window, not a missing check, is what would have admitted the pair: decided from the FRESH
    // snapshot, a third task declaring the same file as the winner is refused too.
    writeTask(w.a, "race-gamma", ["plugin/scripts/claim-task.ts"]);
    const late = await spawnClaim(w, "a", "race-gamma", { barrier: null });
    guard.decisions.push({
      case: "overlap-fresh-snapshot",
      machine: late.machine,
      task: late.task,
      snapshotRevision: sha256Short(lsRemoteTaskRefs(w).join("\n")),
      verdict: verdictOf(late),
      exit: late.status,
      reason: reasonOf(late),
    });
    assert.equal(late.status, 1, `a fresh-snapshot overlapping claim must be refused: ${late.stdout}${late.stderr}`);
    assert.equal(verdictOf(late), "touches-overlap");
    assert.match(`${late.stdout}${late.stderr}`, new RegExp(`touches overlap in-flight task ${winnerTask}`));
  });
});

// ── AC1 positive control: disjoint tasks are both admitted ─────────────────────────────────────────

test("AC1 control: a DISJOINT-Touches pair decided from the same snapshot is also both admitted (admission is not simply broken)", async () => {
  await withWorld("disjoint", async (w) => {
    seedAndCloneB(w, {
      "race-delta": ["plugin/scripts/release-task.sh"],
      "race-epsilon": ["plugin/test/claim-overlap-race.test.mjs"],
    });
    const o = await synchronizedClaims(w, "disjoint", "race-delta", "race-epsilon");
    recordDecisions("disjoint-control", o);
    assert.deepEqual(o.reads.map((r) => r.trim()), ["", ""], "both decisions come from the same empty snapshot");
    assert.deepEqual(o.results.map(verdictOf), ["claimed", "claimed"], `a disjoint pair must both be admitted: ${JSON.stringify(o.results.map((r) => r.stdout + r.stderr))}`);
    assert.deepEqual(
      o.refsAfter.map((l) => l.split("\t")[1]).sort(),
      ["refs/heads/task/race-delta", "refs/heads/task/race-epsilon"],
    );
  });
});

// ── AC1 positive control: the SAME task is still admitted exactly once ────────────────────────────

test("AC1 control: the SAME task claimed by both machines from the same snapshot admits exactly one (per-ref CAS survives)", async () => {
  await withWorld("sametask", async (w) => {
    seedAndCloneB(w, { "race-zeta": ["plugin/scripts/claim-task.ts"] });
    const o = await synchronizedClaims(w, "sametask", "race-zeta", "race-zeta");
    recordDecisions("same-task-control", o);
    assert.deepEqual(o.reads.map((r) => r.trim()), ["", ""], "both decisions come from the same empty snapshot");
    const verdicts = o.results.map(verdictOf).sort();
    assert.deepEqual(verdicts, ["already-claimed", "claimed"], `exactly one claimant must win (got ${JSON.stringify(verdicts)})`);
    assert.deepEqual(o.results.map((r) => r.status).sort(), [0, 1], "one process exits 0, the other 1");
    const refs = o.refsAfter.map((l) => l.split("\t")[1]);
    assert.deepEqual(refs, ["refs/heads/task/race-zeta"], "exactly one claim marker exists on the remote");
    // The loser is refused by the CANONICAL-REF compare-and-swap (its entry is already there), not by
    // the Touches check and not by the marker push.
    assert.match(
      o.results.map((r) => r.stdout + r.stderr).join("\n"),
      /already-claimed: task\/race-zeta is already in-flight/,
      "the loser is refused by the canonical-ref CAS, not by the Touches check",
    );
    assert.deepEqual(readLedgerEntries(w).map((e) => e.id), ["race-zeta"], "exactly one admission in the canonical ref");
  });
});

// ── AC2: the isolation guard (and its negative control) ───────────────────────────────────────────

test("AC2 guard: every remote resolves to the test-created temp bare repo, all shim checks passed, no production claim/push/delete/reclaim was invoked", () => {
  // Production remotes configured in THIS checkout (if any) must never appear in the harness audit.
  const remoteOut = spawnSync("git", ["-C", repoRoot, "remote", "-v"], { encoding: "utf8" }).stdout ?? "";
  const productionUrls = remoteOut.split("\n").map((l) => l.trim().split(/\s+/)[1]).filter(Boolean);

  assert.ok(guard.worlds.length >= 3, `the guard must cover every world the harness built (got ${guard.worlds.length})`);
  for (const world of guard.worlds) {
    assert.ok(world.shared.startsWith(TMP_REAL + sep), `world remote must be under os.tmpdir(): ${world.shared}`);
    assert.ok(world.root.startsWith(TMP_REAL + sep), `world root must be under os.tmpdir(): ${world.root}`);
    assert.equal(world.bare, "true", `the remote must be a bare repo the test created: ${world.shared}`);
    assert.deepEqual(world.violations, [], `the git shim must report zero remote-scope violations: ${JSON.stringify(world.violations)}`);
    // Non-vacuity: the shim actually mediated the remote-touching commands.
    assert.ok(world.shimLsRemote >= 2, `the shim must have mediated snapshot reads (got ${world.shimLsRemote})`);
    assert.ok(world.shimPush >= 2, `the shim must have mediated pushes (got ${world.shimPush})`);
  }

  assert.ok(guard.invocations.length >= 7, `all claim processes must be audited (got ${guard.invocations.length})`);
  assert.ok(existsSync(releaseTaskSh), "the release/delete path exists — so 'never invoked here' is a real property, not a missing file");
  assert.equal(guard.invocations.some((i) => i.script === basename(releaseTaskSh)), false, "release/delete was never invoked by this harness");
  for (const inv of guard.invocations) {
    assert.equal(inv.script, "claim-task.sh", "only the claim path may run (never release/delete/reclaim)");
    assert.equal(inv.argv.includes("--reclaim"), false, "no reclaim may run");
    assert.equal(inv.argv.includes("--status"), false, "no status probe may run");
    assert.equal(inv.quayClaimRemoteEnv, undefined, "no configured claim remote may be inherited");
    assert.equal(inv.pathFirst, inv.shimDir, "the guarded git shim must be first on PATH for every claim process");
    assert.ok(inv.root.startsWith(TMP_REAL + sep), `--root must be a temp machine clone (${inv.root})`);
    assert.ok(inv.remote.startsWith(TMP_REAL + sep), `--remote must be a temp bare repo (${inv.remote})`);
    assert.equal(inv.remoteArgReal, inv.remote, "the --remote argument must resolve to the audited temp bare repo");
    for (const url of productionUrls) {
      assert.equal(inv.remote.includes(url), false, `a configured production remote must never be named (${url})`);
    }
    assert.equal(/github\.com|ssh:\/\/|https:\/\//.test(inv.remote), false);
  }

  // NEGATIVE CONTROL (hard rule 4): the guard can FAIL. A real bare repo under the SAME temp root —
  // but not the allowed one — must be refused with exit 97 and a recorded violation. Without this,
  // "zero violations" above would be an untested constant.
  const decoyRoot = makeTmp("decoy");
  try {
    const decoy = join(decoyRoot, "decoy.git");
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", decoy).status, 0);
    const decoyAudit = join(decoyRoot, "audit.log");
    writeFileSync(decoyAudit, "");
    const shimDir = join(decoyRoot, "shim-bin");
    mkdirSync(shimDir, { recursive: true });
    const shim = join(shimDir, "git");
    // Allowed remote = the decoy's SIBLING (a different real repo): identity, not tmp-ness, is checked.
    const allowedElsewhere = join(decoyRoot, "allowed-elsewhere.git");
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", allowedElsewhere).status, 0);
    writeFileSync(shim, shimSource(REAL_GIT, realpathSync(allowedElsewhere), decoyAudit), "utf8");
    chmodSync(shim, 0o755);
    const env = { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, QUAY_RACE_BARRIER: "", QUAY_RACE_AUDIT: decoyAudit };
    delete env.QUAY_CLAIM_REMOTE;
    const refused = spawnSync("git", ["-C", decoyRoot, "ls-remote", "--heads", decoy, "refs/heads/task/*"], { encoding: "utf8", env });
    assert.equal(refused.status, 97, `the shim must refuse a non-allowed remote (exit 97); got ${refused.status}: ${refused.stderr}`);
    const violationLines = readFileSync(decoyAudit, "utf8").split("\n").filter((l) => l.startsWith("violation:"));
    assert.equal(violationLines.length, 1, "the refusal must be recorded as a violation");
    assert.match(violationLines[0], /outside the test-created temp bare repo/);
  } finally {
    cleanup(decoyRoot);
  }
});

// ── AC1 report: observed policy + historical incidence (measured, or unavailable + why) ────────────

const COMPLETE_CARRIER_FIELDS = [
  "a claim-kind marker (a `kind`/`type`/`event`/`action` value or `claim*` key naming a claim attempt)",
  "the in-flight peer task set the decision was made against",
  "the decision snapshot revision",
  "the verdict (claimable / touches-overlap / already-claimed) and push outcome",
];

/**
 * A COMPLETE per-claim carrier is defined structurally, not by keyword (hard rule 2): a JSON record
 * whose kind/claim signal names a claim attempt AND that carries the peer set, the snapshot revision
 * and the verdict. Anything less cannot distinguish "both admitted from a stale snapshot" from
 * "refused", so it cannot support an incidence measurement.
 */
function isCompleteClaimRecord(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  const entries = Object.entries(obj);
  const has = (re) => entries.some(([k, v]) => re.test(k) && v !== null && v !== undefined);
  const kind = entries.find(([k, v]) => /^(kind|type|event|action|op)$/.test(k) && typeof v === "string");
  const claimSignal = (kind !== undefined && /claim/i.test(kind[1])) || entries.some(([k, v]) => /^claim/i.test(k) && v);
  if (!claimSignal) return false;
  return (
    has(/^(peers?|peer_?tasks?|in_?flight(_tasks)?|candidates?)$/i) &&
    has(/^snapshot/i) &&
    has(/^(verdict|decision|outcome|result)$/i)
  );
}

function readBoundedTail(file, maxBytes) {
  const size = statSync(file).size;
  if (size <= maxBytes) return { text: readFileSync(file, "utf8"), bytes: size, truncated: false };
  // A real bounded read — never slurp a 271 MB carrier to sample its schema.
  const buf = Buffer.alloc(maxBytes);
  const fd = openSync(file, "r");
  let got = 0;
  try {
    got = readSync(fd, buf, 0, maxBytes, size - maxBytes);
  } finally {
    closeSync(fd);
  }
  const text = buf.subarray(0, got).toString("utf8").split("\n").slice(1).join("\n"); // drop the partial first line
  return { text, bytes: got, truncated: true };
}

/**
 * Inspect the local task/worker/claim carriers for a measurable past incidence.
 *
 * SCOPE (hard rule 5): the candidate set is (a) every `.jsonl` in the two state dirs whose NAME
 * names a claim carrier, plus (b) the fixed known state carriers a claim decision would plausibly be
 * recorded in (worker rounds, dispatch records, gate events, per-task suite records, task status
 * events). Each file is read as a bounded TAIL sample (schema is uniform per carrier, so the sample
 * decides whether the carrier's schema can support the measurement). `suite-load-*.jsonl` is
 * excluded by name: it carries a TASK ID in its filename (many contain the word "claim") but its
 * schema is per-test resource telemetry, not claim decisions.
 */
function measureHistoricalIncidence(root, producerRoot) {
  const dirs = [".quay", "orchestration"];
  const fixed = new Set([
    "worker-round.jsonl",
    "dispatch-record.jsonl",
    "gate-events.jsonl",
    "per-task-suite-records.jsonl",
    "task-status-events.jsonl",
  ]);
  const MAX_TAIL = 200 * 1024;
  const checked = [];
  let records = 0;
  let complete = 0;
  let source = null;
  let window = null;
  let firstTs = null;
  let lastTs = null;

  for (const dirRel of dirs) {
    const dir = join(root, dirRel);
    if (!existsSync(dir)) {
      checked.push({ carrier: `${dirRel}/`, note: "absent on this host" });
      continue;
    }
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith(".jsonl")) continue;
      const isClaimNamed = /claim/i.test(name) && !/^suite-load-/.test(name);
      if (!isClaimNamed && !fixed.has(name)) continue;
      const rel = `${dirRel}/${name}`;
      let sample;
      try {
        sample = readBoundedTail(join(dir, name), MAX_TAIL);
      } catch (err) {
        checked.push({ carrier: rel, note: `unreadable: ${err.message}` });
        continue;
      }
      let fileRecords = 0;
      let fileComplete = 0;
      for (const line of sample.text.split("\n")) {
        if (!line.trim()) continue;
        fileRecords += 1;
        let obj;
        try { obj = JSON.parse(line); } catch { continue; }
        if (isCompleteClaimRecord(obj)) {
          fileComplete += 1;
          source = rel;
          const ts = typeof obj.ts === "string" ? obj.ts : null;
          if (ts) { firstTs = firstTs && firstTs < ts ? firstTs : ts; lastTs = lastTs && lastTs > ts ? lastTs : ts; }
        }
      }
      records += fileRecords;
      complete += fileComplete;
      const keys = (() => {
        try {
          const obj = JSON.parse(sample.text.split("\n").find((l) => l.trim()) ?? "{}");
          return Object.keys(obj).slice(0, 8).join(",");
        } catch { return "unparseable"; }
      })();
      checked.push({
        carrier: rel,
        note: `${fileRecords} record(s) in a ${sample.truncated ? "tail " : ""}${Math.round(sample.bytes / 1024)}KiB sample; keys: ${keys}${fileComplete ? `; COMPLETE RECORDS: ${fileComplete}` : "; no claim snapshot/verdict fields"}`,
      });
    }
  }
  if (lastTs) window = { from: firstTs, to: lastTs };

  // Producer half: the claiming flow emits no per-claim DECISION record (a carrier that could carry
  // a snapshot revision or verdict), so no carrier can exist for claims made by this mechanism.
  // ⚠️ It DOES write exactly one local file since gap-claim-owner-generation-fencing: the OWNER
  // identity record `<git-common-dir>/quay-claim-owner/<id>.json` (generation + owner token +
  // remote — no snapshot, no verdict). That file is an identifier for release fencing, not a
  // decision log, so it cannot make this reading "measured"; the two are detected separately so the
  // "unavailable" verdict below rests on the absence of the DECISION carrier, not on "no writes at
  // all" (which is no longer true and must not be asserted).
  const sh = readFileSync(join(producerRoot, "plugin", "scripts", "claim-task.sh"), "utf8");
  const ts = readFileSync(join(producerRoot, "plugin", "scripts", "claim-task.ts"), "utf8");
  const producerWritesDecisionRecord = /appendFileSync|createWriteStream/.test(sh + ts) || />>\s*"?[^\s&]*\.(jsonl|log)/.test(sh);
  const producerWritesOwnerRecord = /quay-claim-owner/.test(sh + ts) && /writeFileSync/.test(ts);

  return {
    status: complete > 0 ? "measured" : "unavailable",
    count: complete,
    source,
    window,
    producerWritesDecisionRecord,
    producerWritesOwnerRecord,
    checked,
    missingCarrier:
      "no local carrier records per-claim decisions (needed: " + COMPLETE_CARRIER_FIELDS.join(" + ") + ")",
    reason:
      "the claiming flow appends no per-claim DECISION record (claim-task.sh / claim-task.ts write only the owner identity record, which carries no snapshot revision or verdict), and none of the inspected carriers carries a decision snapshot revision or verdict — so overlapping-claim incidence cannot be measured from local history and no production incident is claimed",
    recordsScanned: records,
  };
}

/**
 * The local history carriers live in the MAIN checkout, not in this (possibly partial) worktree —
 * a worktree's `.quay/` is a PARTIAL carrier snapshot, and reading it would turn an incomplete copy
 * into a false "unavailable". `git-common-dir` names the shared git dir; its parent is the main
 * working tree (`repoRoot` itself for a plain clone).
 */
function resolveHistoryRoot() {
  const r = spawnSync("git", ["-C", repoRoot, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  const common = (r.stdout ?? "").trim();
  if (r.status === 0 && common && basename(common) === ".git") {
    const mainRoot = dirname(common);
    if (existsSync(join(mainRoot, "tasks"))) return realpathSync(mainRoot);
  }
  return realpathSync(repoRoot);
}

test("AC1 report: states the observed policy and the historical-incidence reading (measured with source/window, or unavailable + missing carrier)", () => {
  const historyRoot = resolveHistoryRoot();
  const incidence = measureHistoricalIncidence(historyRoot, repoRoot);
  const decisions = guard.decisions;
  assert.ok(decisions.length >= 7, `the report must carry every observed decision (got ${decisions.length})`);

  const byCase = (c) => decisions.filter((d) => d.case === c);
  const fmt = (d) => `${d.machine}:${d.task}=${d.verdict}(exit ${d.exit})${d.reason ? ` [${d.reason}]` : ""}`;

  const lines = [];
  lines.push("REPORT current-policy: claim admission = a Touches-overlap check evaluated against the complete snapshot (the canonical ref refs/heads/quay/claim-ledger unioned with the visible task/* markers), then ONE expected-old-OID compare-and-swap on that canonical ref, then the per-task marker push. Distinct task ids now CONTEND on the same ref, so two overlapping-Touches tasks decided from the same snapshot admit exactly one — the loser's CAS misses, re-reads and re-evaluates.");
  lines.push(`REPORT observed-overlap-old-snapshot: snapshot=${byCase("overlap-old-snapshot")[0]?.snapshotRevision} refs-at-decision=0 decisions=[${byCase("overlap-old-snapshot").map(fmt).join(", ")}]`);
  lines.push(`REPORT control-disjoint: decisions=[${byCase("disjoint-control").map(fmt).join(", ")}]`);
  lines.push(`REPORT control-same-task: decisions=[${byCase("same-task-control").map(fmt).join(", ")}]`);
  lines.push(`REPORT control-overlap-fresh-snapshot: decisions=[${byCase("overlap-fresh-snapshot").map(fmt).join(", ")}]`);
  lines.push(`REPORT historical-incidence-root: ${historyRoot} (git-common-dir — never a worktree's partial .quay snapshot)`);
  if (incidence.status === "measured") {
    lines.push(`REPORT historical-incidence: measured=${incidence.count} source=${incidence.source} window=${incidence.window?.from ?? "?"}..${incidence.window?.to ?? "?"}`);
  } else {
    lines.push("REPORT historical-incidence: unavailable");
    lines.push(`REPORT missing-carrier: ${incidence.missingCarrier}`);
    lines.push(`REPORT missing-carrier-reason: ${incidence.reason}`);
  }
  lines.push(`REPORT carriers-checked: ${incidence.checked.map((c) => `${c.carrier} — ${c.note}`).join(" | ")}`);
  lines.push(`REPORT no-production-incident-claim: historical evidence absent (records scanned: ${incidence.recordsScanned}; producer emits a per-claim decision record: ${incidence.producerWritesDecisionRecord}; producer writes the owner identity record: ${incidence.producerWritesOwnerRecord}) — this report claims a REPRODUCED local race, not a production incident.`);
  for (const line of lines) console.log(line);

  const text = lines.join("\n");
  assert.match(text, /REPORT current-policy: claim admission = a Touches-overlap check/, "the report must state the observed policy");
  assert.match(text, /refs\/heads\/quay\/claim-ledger/, "the report must name the canonical ref the CAS is on");
  assert.match(text, /REPORT observed-overlap-old-snapshot: snapshot=sha256:[0-9a-f]{16} refs-at-decision=0/, "the report must record the exact snapshot revision and the empty decision window");
  assert.match(text, /REPORT observed-overlap-old-snapshot: .*decisions=\[.*(touches-overlap).*(claimed)|decisions=\[.*(claimed).*(touches-overlap)/, "the synchronized overlapping pair admits exactly one");
  assert.match(text, /REPORT control-disjoint: /);
  assert.match(text, /REPORT control-same-task: /);
  assert.match(text, /REPORT control-overlap-fresh-snapshot: decisions=\[a:race-gamma=touches-overlap/, "the fresh-snapshot overlapping claim must be refused for the overlap reason");
  assert.match(text, /REPORT historical-incidence-root: \//, "the report must name where the history was read");
  if (incidence.status === "measured") {
    assert.match(text, /REPORT historical-incidence: measured=\d+ source=\S+ window=\S+\.\.\S+/, "a measured incidence must name its source and window");
  } else {
    // "unavailable" stands only because no per-claim DECISION carrier is emitted; the owner identity
    // record IS written (release fencing), so asserting "no writes at all" would now be false.
    assert.equal(incidence.producerWritesDecisionRecord, false, "the claiming flow must emit no per-claim decision record for the 'unavailable' reading to stand");
    assert.equal(incidence.producerWritesOwnerRecord, true, "…while the owner identity record must be present, or the fencing guarantee lost its evidence");
    assert.match(text, /REPORT historical-incidence: unavailable/);
    assert.match(text, /REPORT missing-carrier: no local carrier records per-claim decisions/, "the report must name what a complete carrier would need");
    assert.ok(incidence.missingCarrier.length > 60, "the missing-carrier reason must be specific, not a bare label");
    assert.match(text, /REPORT no-production-incident-claim: historical evidence absent/);
  }
});

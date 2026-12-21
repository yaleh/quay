// @test-group engine
// gap-claim-protocol-shadow-experiment — the SHADOW comparison of the two shared-remote claim
// admission policies (goal criterion AC-1027; contemporary concurrency evidence is AC-1025's
// plugin/test/claim-overlap-race.test.mjs).
//
// WHAT THIS FILE IS: a READ-ONLY comparison. One frozen, revision-bound claim snapshot (a revision
// plus each in-flight task's declared `## Touches`) is decided by BOTH policies in
// plugin/scripts/claim-task.ts — the CURRENT snapshot-only one (`decideSnapshotOnly`, which calls the
// production `decideClaim`) and the CANDIDATE single-CAS-ledger one (`ledgerAdmissionCycle`) — and
// the per-candidate verdicts, reasons, disagreements and decision cost are recorded, then replayed
// to prove the report is reproducible.
//
// WHAT IT IS NOT: a concurrency proof of the candidate. AC1 is a SEMANTIC decision/cost comparison
// over one frozen revision; it says nothing about atomicity. Atomicity is what the isolated local
// races prove (AC-1025's file above). AC2 adds the candidate's own boundary evidence — a real
// compare-and-swap on one ledger ref in a `mkdtemp`-created LOCAL BARE repo — showing that a CAS
// miss forces a complete snapshot re-read and a Touches re-evaluation. That arm is isolated local
// state, never a production remote.
//
// ISOLATION: every repository this file touches is created by the test under `os.tmpdir()` (R1/R7/R8
// of the test-isolation contract: per-run-unique root, never the shared checkout). A `git` shim on
// PATH (a) audits every invocation, (b) refuses any target outside the test-created root with exit
// 97, and (c) refuses push/delete/remote mutation outright — so "no production push/delete/reclaim"
// is structural, and its own negative control proves the guard can actually fail.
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

import { decodeLedger, encodeLedger, shadowCompare, snapshotRevision } from "../scripts/claim-task.ts";
import { expandDeclaredTouches } from "../scripts/concurrent-batch-scheduler.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTaskTs = join(repoRoot, "plugin", "scripts", "claim-task.ts");
const claimTaskSh = join(repoRoot, "plugin", "scripts", "claim-task.sh");
const releaseTaskSh = join(repoRoot, "plugin", "scripts", "release-task.sh");
const schedulerTs = join(repoRoot, "plugin", "scripts", "concurrent-batch-scheduler.ts");

// Real git, resolved BEFORE any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim exists (got '${REAL_GIT}')`);
const TMP_REAL = realpathSync(tmpdir());

// ── the frozen snapshot and the candidate order (hand-written data, not derived at run time) ─────
// The snapshot is EMPTY of the candidates on purpose: it is the state a claimant sees when the
// remote has one unrelated in-flight claim. `shadow-beta` deliberately declares the same file as
// `shadow-alpha` (a genuine Touches overlap) — that pair is the disagreement.
const FROZEN_SNAPSHOT = [{ id: "shadow-running", touches: ["plugin/test/claim-overlap-race.test.mjs"] }];
const CANDIDATES = [
  { id: "shadow-alpha", touches: ["plugin/scripts/claim-task.ts"] },
  { id: "shadow-beta", touches: ["plugin/scripts/claim-task.ts"] },
  { id: "shadow-gamma", touches: ["plugin/scripts/claim-task.sh"] },
  { id: "shadow-delta", touches: ["plugin/test/claim-overlap-race.test.mjs"] },
  { id: "shadow-running", touches: ["plugin/test/claim-overlap-race.test.mjs"] },
];
// The production declared-path expander (single source): declared literal paths need no filesystem.
const expand = (globs) => expandDeclaredTouches(globs, repoRoot);

const byId = (decisions) => Object.fromEntries(decisions.map((d) => [d.candidateId, d]));
const fmtDecisions = (decisions) => decisions.map((d) => `${d.candidateId}=${d.verdict}`).join(", ");
const fmtCost = (c) => `reads=${c.snapshotReads} expansions=${c.expansions} cas=${c.casAttempts} misses=${c.casMisses}`;

// ── AC1: the pure comparison over one frozen revision ────────────────────────────────────────────

test("AC1: both policies decide a frozen revision-bound snapshot; reasons, disagreements, cost and a deterministic replay are recorded", () => {
  const run = shadowCompare({ snapshot: FROZEN_SNAPSHOT, candidates: CANDIDATES, expand });
  const replay = shadowCompare({ snapshot: FROZEN_SNAPSHOT, candidates: CANDIDATES, expand });

  // The revision is CONTENT-addressed: same claims ⇒ same revision, independent of entry order.
  assert.equal(run.revision, snapshotRevision(FROZEN_SNAPSHOT));
  assert.equal(run.revision, snapshotRevision([...FROZEN_SNAPSHOT].reverse()), "entry order must not move the revision");
  assert.match(run.revision, /^sha256:[0-9a-f]{16}$/);

  // Non-vacuity: both policies decided EVERY candidate, and every decision is bound to a revision
  // and carries a specific reason (a bare status word is not a recorded decision).
  assert.deepEqual(run.candidates, CANDIDATES.map((c) => c.id));
  assert.equal(run.snapshotOnly.length, CANDIDATES.length);
  assert.equal(run.casLedger.length, CANDIDATES.length);
  for (const d of [...run.snapshotOnly, ...run.casLedger]) {
    assert.equal(typeof d.revision, "string");
    assert.match(d.revision, /^sha256:[0-9a-f]{16}$/, "every decision must name the revision it was bound to");
    assert.equal(typeof d.reason, "string");
    assert.ok(d.reason.length > 10, `every decision must carry a specific reason (got ${JSON.stringify(d.reason)})`);
    assert.equal(typeof d.cost.expansions, "number");
  }
  // Every snapshot-only decision was bound to THE frozen revision (that is the current policy).
  for (const d of run.snapshotOnly) assert.equal(d.revision, run.revision);

  const snap = byId(run.snapshotOnly);
  const led = byId(run.casLedger);

  // The semantic difference the experiment exists to record: two DISTINCT tasks declaring the same
  // file are both claimable under the current policy (each reads the frozen snapshot independently),
  // while the ledger admits the first and refuses the second for that same declared overlap.
  assert.equal(snap["shadow-alpha"].verdict, "claimable");
  assert.equal(snap["shadow-beta"].verdict, "claimable", "the current policy has no way to see alpha");
  assert.equal(led["shadow-alpha"].verdict, "admitted");
  assert.equal(led["shadow-beta"].verdict, "touches-overlap");
  assert.match(led["shadow-beta"].reason, /shadow-alpha/, "the refusal must name the in-flight task it overlaps");

  // Where the policies agree, they agree for the right reason (not by accident).
  assert.equal(snap["shadow-gamma"].verdict, "claimable");
  assert.equal(led["shadow-gamma"].verdict, "admitted");
  assert.equal(snap["shadow-delta"].verdict, "touches-overlap");
  assert.equal(led["shadow-delta"].verdict, "touches-overlap");
  assert.match(led["shadow-delta"].reason, /shadow-running/);
  assert.equal(snap["shadow-running"].verdict, "already-claimed");
  assert.equal(led["shadow-running"].verdict, "already-claimed");

  // Disagreements are the COMPLETE set of differing outcomes — computed independently here from
  // the policy-neutral `accepted` bit, so a recorded disagreement that is not real (or a real one
  // that was dropped) fails. Comparing verdict WORDS would be wrong: "claimable" and "admitted" are
  // the same outcome in each policy's vocabulary.
  const differing = CANDIDATES.filter((c) => snap[c.id].accepted !== led[c.id].accepted).map((c) => c.id);
  assert.deepEqual(run.disagreements.map((d) => d.candidate), differing);
  assert.deepEqual(differing, ["shadow-beta"]);
  const disagreement = run.disagreements[0];
  assert.equal(disagreement.snapshotOnly.verdict, "claimable");
  assert.equal(disagreement.casLedger.verdict, "touches-overlap");
  assert.match(disagreement.casLedger.reason, /shadow-alpha/);

  // DECISION COST is counted work, not a declared number: each policy's total is the sum of its own
  // decisions' counters, and every counter is incremented by the policy code itself.
  const sum = (decisions, key) => decisions.reduce((n, d) => n + d.cost[key], 0);
  for (const key of ["snapshotReads", "expansions", "casAttempts", "casMisses"]) {
    assert.equal(run.cost.snapshotOnly[key], sum(run.snapshotOnly, key), `snapshot-only ${key} total must be the sum of its decisions`);
    assert.equal(run.cost.casLedger[key], sum(run.casLedger, key), `cas-ledger ${key} total must be the sum of its decisions`);
  }
  assert.equal(run.cost.snapshotOnly.casAttempts, 0, "the current policy never writes a ledger");
  assert.equal(run.cost.casLedger.casAttempts, 2, "the ledger writes once per admitted candidate");
  assert.equal(run.cost.casLedger.casMisses, 0, "the single-writer comparison has no CAS miss");
  // The ledger's re-evaluation is visible as strictly MORE Touches work for the same decisions.
  assert.ok(
    run.cost.casLedger.expansions > run.cost.snapshotOnly.expansions,
    `the ledger must pay more Touches work (${run.cost.casLedger.expansions} vs ${run.cost.snapshotOnly.expansions})`,
  );
  assert.equal(run.cost.snapshotOnly.expansions, 8, "fixture cost: 4 pair checks x 2 declared-path expansions");
  assert.equal(run.cost.casLedger.expansions, 14, "fixture cost: the ledger re-evaluates against a growing admitted set");
  // Refusals stop at the first overlapping peer — recorded per evaluation, including the peer set.
  assert.deepEqual(led["shadow-beta"].evaluations.map((e) => e.verdict), ["touches-overlap"]);
  assert.deepEqual(led["shadow-beta"].evaluations[0].peerIds, ["shadow-alpha", "shadow-running"]);
  assert.equal(led["shadow-beta"].evaluations[0].expansions, 2);
  assert.equal(led["shadow-running"].evaluations[0].expansions, 0, "already-claimed needs no Touches work");

  // REPLAY: decisions AND report fields are identical — the report is reproducible from the input.
  assert.deepEqual(replay, run, "replaying the same frozen snapshot must reproduce the report exactly");

  // ── REPORT ────────────────────────────────────────────────────────────────────────────────────
  const lines = [];
  lines.push(`REPORT frozen-snapshot: revision=${run.revision} entries=[${FROZEN_SNAPSHOT.map((e) => e.id).join(", ")}] candidates=[${run.candidates.join(", ")}]`);
  lines.push(`REPORT policy-snapshot-only: decisions=[${fmtDecisions(run.snapshotOnly)}]`);
  lines.push(`REPORT policy-cas-ledger: decisions=[${fmtDecisions(run.casLedger)}]`);
  for (const d of run.disagreements) {
    lines.push(`REPORT disagreement: ${d.candidate} snapshot-only=${d.snapshotOnly.verdict} cas-ledger=${d.casLedger.verdict} [${d.casLedger.reason}]`);
  }
  lines.push(`REPORT decision-cost: snapshot-only={${fmtCost(run.cost.snapshotOnly)}} cas-ledger={${fmtCost(run.cost.casLedger)}}`);
  lines.push(
    `REPORT tradeoff: the single ledger ref serializes admission (one CAS + ${run.cost.casLedger.expansions} Touches expansions here) and in exchange refuses ${run.disagreements.length} overlapping claim(s) the snapshot-only policy admits; a CAS miss adds one complete snapshot re-read plus one full Touches re-evaluation`,
  );
  lines.push(
    "REPORT cas-boundary: ONE ledger ref holds the complete admitted set; admission = read ledger → evaluate Touches → compare-and-swap the ref from the read revision to the including revision. A miss is not a refusal: the candidate re-reads the whole snapshot and re-evaluates Touches (measured in the concurrent local arm below).",
  );
  lines.push(
    "REPORT shadow-is-not-concurrency-proof: this comparison is a semantic decision/cost comparison over ONE frozen revision. It proves neither mutual exclusion nor atomicity; concurrent correctness is established by the isolated local races in plugin/test/claim-overlap-race.test.mjs (goal AC-1025), not by these numbers.",
  );
  lines.push(
    "REPORT production-path: WIRED — the ledger pair (`ledgerAdmissionCycle` + the `--admit` git adapter) now IS the shared-remote admission boundary in claim-task.ts/claim-task.sh (gap-claim-atomic-admission); the comparison below remains semantic-only, and concurrency correctness is established by plugin/test/claim-protocol-concurrency.test.mjs and plugin/test/claim-overlap-race.test.mjs, never by this file.",
  );
  lines.push("REPORT replay: decisions-identical=true report-fields-identical=true (deep-equal on the whole report)");
  for (const line of lines) console.log(line);

  const text = lines.join("\n");
  assert.match(text, /REPORT frozen-snapshot: revision=sha256:[0-9a-f]{16} /);
  assert.match(text, /REPORT policy-snapshot-only: decisions=\[shadow-alpha=claimable, shadow-beta=claimable/);
  assert.match(text, /REPORT policy-cas-ledger: decisions=\[shadow-alpha=admitted, shadow-beta=touches-overlap/);
  assert.match(text, /REPORT disagreement: shadow-beta snapshot-only=claimable cas-ledger=touches-overlap/);
  assert.match(text, /REPORT decision-cost: snapshot-only=\{reads=\d+ expansions=8 cas=0 misses=0\} cas-ledger=\{reads=\d+ expansions=14 cas=2 misses=0\}/);
  assert.match(text, /REPORT shadow-is-not-concurrency-proof:/);
  assert.match(text, /REPORT replay: decisions-identical=true report-fields-identical=true/);
});

// ── AC2: the concurrent temporary-local CAS arm + the side-effect guard ──────────────────────────

function makeRoot(prefix) {
  const dir = mkdtempSync(join(tmpdir(), `claim-shadow-${prefix}-`));
  return realpathSync(dir);
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch (_) {
    /* best-effort */
  }
}

/**
 * Bash source of the PATH `git` shim. Two mechanical responsibilities:
 *  1. ALLOWLIST: only read/plumbing subcommands, only against a target inside the test-created root;
 *     push / fetch / ls-remote / remote / branch / tag and any delete flag are refused with exit 97
 *     and recorded as a violation. So the shadow run cannot touch a production remote even by
 *     accident, and "no push / no delete" is a structural property, not a promise.
 *  2. AUDIT: every invocation appends `shim <sub> <resolved-target>` so the guard test can count
 *     what actually ran.
 */
function shimSource(realGit, allowedRoot, auditFile) {
  return `#!/usr/bin/env bash
set -uo pipefail
REAL_GIT=${shq(realGit)}
ALLOWED_ROOT=${shq(allowedRoot)}
AUDIT=${shq(auditFile)}
ALLOWED_SUBS=" init rev-parse show cat-file hash-object mktree commit-tree update-ref for-each-ref "
sub=""; dir=""; i=0
args=("$@")
while [ "$i" -lt "\${#args[@]}" ]; do
  a="\${args[$i]}"
  case "$a" in
    -C) dir="\${args[$((i+1))]:-}"; i=$((i+2)); continue ;;
    --git-dir=*|--work-tree=*|--no-pager) i=$((i+1)); continue ;;
    -*) i=$((i+1)); continue ;;
    *) sub="$a"; break ;;
  esac
done
for a in "\${args[@]}"; do
  case "$a" in
    -d|--delete|-D|--force|-f) echo "violation: destructive flag '$a' on git $sub" >> "$AUDIT"; exit 97 ;;
  esac
done
case "$ALLOWED_SUBS" in
  *" $sub "*) ;;
  *) echo "violation: git subcommand '$sub' is not on the shadow allowlist" >> "$AUDIT"; exit 97 ;;
esac
target=""
if [ "$sub" = "init" ]; then
  j=$((\${#args[@]}-1))
  while [ "$j" -gt 0 ]; do
    case "\${args[$j]}" in
      -*) j=$((j-1)) ;;
      *) target="\${args[$j]}"; break ;;
    esac
  done
else
  target="\${dir:-$PWD}"
fi
if ! resolved="$(cd "$target" 2>/dev/null && pwd -P)"; then
  echo "violation: unresolvable git target '$target'" >> "$AUDIT"; exit 97
fi
case "$resolved/" in
  "\${ALLOWED_ROOT}/"*) ;;
  *) echo "violation: git target '$resolved' is outside the test-created temp root '$ALLOWED_ROOT'" >> "$AUDIT"; exit 97 ;;
esac
echo "shim $sub $resolved" >> "$AUDIT"
exec "$REAL_GIT" "$@"
`;
}

function shq(p) {
  return `'${String(p).replace(/'/g, `'\\''`)}'`;
}

/** One isolated world: a test-created root, an isolated HOME, the git shim, and a bare ledger repo.
 *  The ROOT is created (and cleaned) at the test's call site — `t.after` owns the removal. */
function makeWorld(root) {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, ".gitconfig"), "[init]\n\tdefaultBranch = master\n", "utf8");
  const shimDir = join(root, "shim-bin");
  mkdirSync(shimDir, { recursive: true });
  const audit = join(root, "git-audit.log");
  writeFileSync(audit, "");
  const shim = join(shimDir, "git");
  writeFileSync(shim, shimSource(REAL_GIT, root, audit), "utf8");
  chmodSync(shim, 0o755);
  const ledger = join(root, "claim-ledger.git");
  mkdirSync(ledger, { recursive: true });
  const w = { root, home, shimDir, audit, ledger, gitCalls: 0 };
  const init = gitAt(w, ledger, "init", "-q", "--bare", ledger);
  assert.equal(init.status, 0, `the test must create its own bare ledger repo: ${init.stderr}`);
  return w;
}

function gitEnv(w, extra = {}) {
  const env = {
    ...process.env,
    PATH: `${w.shimDir}:${process.env.PATH}`,
    HOME: w.home,
    GIT_CONFIG_GLOBAL: join(w.home, ".gitconfig"),
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "claim-shadow",
    GIT_AUTHOR_EMAIL: "claim-shadow@example.invalid",
    GIT_COMMITTER_NAME: "claim-shadow",
    GIT_COMMITTER_EMAIL: "claim-shadow@example.invalid",
    ...extra,
  };
  delete env.QUAY_CLAIM_REMOTE; // nothing may inherit a configured claim remote
  delete env.QUAY_SHADOW_ROOT;
  return env;
}

function gitAt(w, dir, ...args) {
  return spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: gitEnv(w) });
}

function gitStdin(w, dir, args, input) {
  return spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", input, env: gitEnv(w) });
}

/** Write `entries` as the ledger document of a NEW commit whose parent is `parent`; return its sha. */
function writeLedgerCommit(w, entries, parent = null) {
  const blob = gitStdin(w, w.ledger, ["hash-object", "-w", "--stdin"], encodeLedger(entries));
  assert.equal(blob.status, 0, `hash-object must succeed: ${blob.stderr}`);
  const tree = gitStdin(w, w.ledger, ["mktree"], `100644 blob ${blob.stdout.trim()}\tledger.json\n`);
  assert.equal(tree.status, 0, `mktree must succeed: ${tree.stderr}`);
  const args = ["commit-tree", tree.stdout.trim(), ...(parent ? ["-p", parent] : []), "-m", "claim-ledger"];
  const commit = gitStdin(w, w.ledger, args, "");
  assert.equal(commit.status, 0, `commit-tree must succeed: ${commit.stderr}`);
  return commit.stdout.trim();
}

function readLedgerState(w) {
  const rev = gitAt(w, w.ledger, "rev-parse", "refs/heads/claim-ledger");
  assert.equal(rev.status, 0, `the ledger ref must exist: ${rev.stderr}`);
  const revision = rev.stdout.trim();
  const shown = gitAt(w, w.ledger, "show", `${revision}:ledger.json`);
  assert.equal(shown.status, 0, `the ledger document must be readable: ${shown.stderr}`);
  return { revision, entries: decodeLedger(shown.stdout) };
}

/** The claimant adapter: a thin git-backed wrapper around the production ledger policy. */
function claimantSource() {
  return `#!/usr/bin/env node
// claim-shadow-claimant — generated by plugin/test/claim-protocol-shadow.test.mjs.
// A THIN adapter only: the policy loop and the ledger codec are imported from the production claim
// module (single source). This file supplies a git-backed ledger reader and a real CAS write.
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeLedger, encodeLedger, ledgerAdmissionCycle } from ${JSON.stringify(claimTaskTs)};
import { expandDeclaredTouches } from ${JSON.stringify(schedulerTs)};

const [taskId, touchesJson, ledgerRepo, barrierDir] = process.argv.slice(2);
const touches = JSON.parse(touchesJson);
const expand = (globs) => expandDeclaredTouches(globs, ledgerRepo);

function git(args, input) {
  const r = spawnSync("git", ["-C", ledgerRepo, ...args], { encoding: "utf8", input });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function readLedger() {
  const rev = git(["rev-parse", "refs/heads/claim-ledger"]);
  if (rev.status !== 0) throw new Error("rev-parse failed: " + rev.stderr);
  const revision = rev.stdout.trim();
  const shown = git(["show", revision + ":ledger.json"]);
  if (shown.status !== 0) throw new Error("show failed: " + shown.stderr);
  return { revision, entries: decodeLedger(shown.stdout) };
}

function casLedger({ expectedRevision, entries }) {
  const blob = git(["hash-object", "-w", "--stdin"], encodeLedger(entries));
  if (blob.status !== 0) throw new Error("hash-object failed: " + blob.stderr);
  const tree = git(["mktree"], "100644 blob " + blob.stdout.trim() + "\\tledger.json\\n");
  if (tree.status !== 0) throw new Error("mktree failed: " + tree.stderr);
  const commit = git(["commit-tree", tree.stdout.trim(), "-p", expectedRevision, "-m", "claim " + taskId]);
  if (commit.status !== 0) throw new Error("commit-tree failed: " + commit.stderr);
  const upd = git(["update-ref", "refs/heads/claim-ledger", commit.stdout.trim(), expectedRevision]);
  return upd.status === 0; // a non-zero update-ref IS the CAS miss, not a refusal
}

let awaitingRendezvous = true;
function readLedgerAtBarrier() {
  const led = readLedger();
  if (awaitingRendezvous && barrierDir) {
    awaitingRendezvous = false;
    writeFileSync(join(barrierDir, "read-" + process.pid), "");
    const deadline = Date.now() + 30000;
    const tick = new Int32Array(new SharedArrayBuffer(4));
    while (!existsSync(join(barrierDir, "go"))) {
      if (Date.now() > deadline) throw new Error("barrier timeout: both claimants must reach the base read");
      Atomics.wait(tick, 0, 0, 10);
    }
  }
  return led;
}

try {
  const result = ledgerAdmissionCycle({
    candidateId: taskId,
    candidateTouches: touches,
    readLedger: readLedgerAtBarrier,
    casLedger,
    expand,
  });
  process.stdout.write(JSON.stringify(result) + "\\n");
} catch (err) {
  process.stdout.write(JSON.stringify({ error: String(err && err.message ? err.message : err) }) + "\\n");
  process.exitCode = 1;
}
`;
}

function spawnClaimant(w, barrierDir, taskId, touches) {
  const script = join(w.root, "claimant.mjs");
  if (!existsSync(script)) writeFileSync(script, claimantSource(), "utf8");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", script, taskId, JSON.stringify(touches), w.ledger, barrierDir], {
      env: gitEnv(w),
      cwd: w.root,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("close", (code) => {
      let parsed = null;
      try {
        parsed = JSON.parse(stdout.trim().split("\n").filter(Boolean).pop() ?? "null");
      } catch (_) {
        parsed = null;
      }
      resolve({ taskId, status: code, stdout, stderr, result: parsed });
    });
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

test("AC2: a concurrent local CAS miss re-reads the complete snapshot and re-evaluates Touches; no production push/delete/reclaim happens", async (t) => {
  const root = makeRoot("race");
  const barrierDir = join(root, "barrier");
  // One cleanup owner: release any child still parked on the barrier, then remove the whole root.
  t.after(() => {
    try {
      writeFileSync(join(barrierDir, "go"), "");
    } catch (_) {
      /* the root may already be gone */
    }
    cleanup(root);
  });
  const w = makeWorld(root);
  mkdirSync(barrierDir, { recursive: true });
  const touches = ["plugin/scripts/claim-task.ts"]; // same declaration ⇒ the two claimants overlap
  let outcomes;
  {
    const baseCommit = writeLedgerCommit(w, []);
    const base = gitAt(w, w.ledger, "update-ref", "refs/heads/claim-ledger", baseCommit);
    assert.equal(base.status, 0, `the ledger ref must be created: ${base.stderr}`);
    const baseState = readLedgerState(w);
    assert.deepEqual(baseState.entries, [], "the frozen base ledger starts empty");

    // Both claimants read the SAME base revision (the barrier holds them there) before either CAS.
    const auditBeforeRace = readFileSync(w.audit, "utf8").split("\n").filter(Boolean).length;
    const procs = [spawnClaimant(w, barrierDir, "shadow-race-a", touches), spawnClaimant(w, barrierDir, "shadow-race-b", touches)];
    await waitFor(() => countMarkers(barrierDir, "read-") >= 2, "both claimants reach the base ledger read");
    writeFileSync(join(barrierDir, "go"), "");
    outcomes = await Promise.all(procs);

    for (const o of outcomes) {
      assert.ok(o.result && !o.result.error, `each claimant must report a cycle: ${o.stdout}${o.stderr}`);
    }
    const winners = outcomes.filter((o) => o.result.admitted === true);
    const losers = outcomes.filter((o) => o.result.admitted === false);
    assert.equal(winners.length, 1, `exactly one CAS may win (got ${JSON.stringify(outcomes.map((o) => o.result.verdict))})`);
    assert.equal(losers.length, 1);
    const winner = winners[0];
    const loser = losers[0];

    // Winner: one read, one CAS, no miss.
    assert.equal(winner.result.verdict, "admitted");
    assert.equal(winner.result.cost.snapshotReads, 1);
    assert.equal(winner.result.cost.casAttempts, 1);
    assert.equal(winner.result.cost.casMisses, 0);

    // NEGATIVE CONTROL (the requirement itself): the loser's CAS was a real miss, and the miss forced
    // a COMPLETE snapshot re-read plus a FULL Touches re-evaluation against the enlarged ledger.
    assert.equal(loser.result.verdict, "touches-overlap", `the loser must be refused for the overlap, not for a stale read: ${JSON.stringify(loser.result)}`);
    assert.equal(loser.result.cost.casMisses, 1, "the loser's CAS must have missed");
    assert.equal(loser.result.cost.snapshotReads, 2, "a miss must re-read the complete snapshot exactly once");
    assert.equal(loser.result.cost.casAttempts, 1, "the loser attempts exactly ONE CAS — the one that missed; the refusal on the re-read needs no write");
    assert.equal(loser.result.evaluations.length, 2);
    const [firstEval, secondEval] = loser.result.evaluations;
    assert.deepEqual(firstEval.peerIds, [], "the first decision saw the base ledger (empty)");
    assert.equal(firstEval.verdict, "claimable");
    assert.equal(firstEval.expansions, 0, "no Touches work against an empty ledger");
    assert.notEqual(secondEval.revision, firstEval.revision, "the re-read must see a MOVED revision");
    assert.deepEqual(secondEval.peerIds, [winner.taskId], "the re-read must see the winner's admission");
    assert.equal(secondEval.verdict, "touches-overlap");
    assert.ok(secondEval.expansions >= 2, "the re-evaluation must actually run the Touches check");
    assert.match(loser.result.reason, new RegExp(winner.taskId), "the refusal must name the in-flight winner");

    // The ledger's contents are what the CAS made them: exactly the winner's declaration, one commit.
    const finalState = readLedgerState(w);
    assert.deepEqual(finalState.entries.map((e) => e.id), [winner.taskId]);
    assert.notEqual(finalState.revision, baseState.revision);
    assert.equal(finalState.entries[0].touches[0], touches[0]);

    // ── the side-effect guard ────────────────────────────────────────────────────────────────────
    const auditLines = readFileSync(w.audit, "utf8").split("\n").filter(Boolean);
    const violations = auditLines.filter((l) => l.startsWith("violation:"));
    const subOf = (l) => l.split(/\s+/)[1];
    const raceLines = auditLines.slice(auditBeforeRace);
    assert.deepEqual(violations, [], `no shim violation may be recorded: ${JSON.stringify(violations)}`);
    assert.equal(auditLines.filter((l) => subOf(l) === "push").length, 0, "no push may be executed");
    assert.equal(auditLines.filter((l) => subOf(l) === "ls-remote").length, 0, "no remote read may be executed");
    assert.equal(raceLines.filter((l) => subOf(l) === "update-ref").length, 2, "exactly the two concurrent CAS attempts (one won, one missed)");
    for (const line of auditLines) {
      const target = line.split(/\s+/).slice(2).join(" ");
      assert.ok(target.startsWith(TMP_REAL + sep), `every git target must live under os.tmpdir(): ${line}`);
      assert.ok(target.startsWith(w.root + sep), `every git target must be the test-created root: ${line}`);
    }
    // The reclaim path EXISTS (so "never invoked" is a real property) and was never spawned.
    assert.ok(existsSync(releaseTaskSh), "the release/reclaim path exists — the guard is not vacuous");
    assert.ok(existsSync(claimTaskSh), "the claim wrapper exists");
    const allOutput = outcomes.map((o) => o.stdout + o.stderr).join("\n");
    assert.equal(/release-task|reclaim|--delete/.test(allOutput), false, "no claimant may mention or run release/reclaim");
    // The ONLY child processes this arm spawns are claimants running THIS generated adapter, so the
    // adapter's own source is what makes "no push / delete / reclaim" structural rather than promised.
    const adapterSource = readFileSync(join(w.root, "claimant.mjs"), "utf8");
    assert.equal(/release-task|reclaim/.test(adapterSource), false, "the spawned adapter cannot reach the release/reclaim path");
    assert.equal(/push|--delete|'-d'|"-d"/.test(adapterSource), false, "the spawned adapter cannot push or delete");

    // Measured side effects of the shadow run (before the negative control perturbs the audit).
    const pushCount = auditLines.filter((l) => subOf(l) === "push").length;
    const deleteAttempts = auditLines.filter((l) => /^violation: .*(destructive flag|delete)/.test(l)).length;
    const reclaimRefs = auditLines.filter((l) => /release-task|reclaim/.test(l)).length;

    // The PURE comparison from AC1 performs no git work at all: bracket the audit around a call.
    const before = auditLines.length;
    shadowCompare({ snapshot: FROZEN_SNAPSHOT, candidates: CANDIDATES, expand });
    const after = readFileSync(w.audit, "utf8").split("\n").filter(Boolean).length;
    assert.equal(after, before, "the shadow comparison must perform no git operation whatsoever");

    // GUARD NEGATIVE CONTROL (hard rule 4): the guard must be able to FAIL. A push and a delete
    // aimed at the test ledger are both refused with exit 97, recorded as violations, and the delete
    // provably did not happen.
    const push = spawnSync("git", ["-C", w.ledger, "push", w.ledger, "HEAD:refs/heads/pushed"], { encoding: "utf8", env: gitEnv(w) });
    assert.equal(push.status, 97, `a push must be refused by the shim (got ${push.status}: ${push.stderr})`);
    const del = spawnSync("git", ["-C", w.ledger, "update-ref", "-d", "refs/heads/claim-ledger"], { encoding: "utf8", env: gitEnv(w) });
    assert.equal(del.status, 97, `a ref delete must be refused by the shim (got ${del.status}: ${del.stderr})`);
    const postControl = readFileSync(w.audit, "utf8").split("\n").filter((l) => l.startsWith("violation:"));
    assert.equal(postControl.length, 2, `both refused operations must be recorded: ${JSON.stringify(postControl)}`);
    assert.match(postControl[0], /push/);
    assert.match(postControl[1], /destructive flag '-d'/);
    assert.equal(readLedgerState(w).revision, finalState.revision, "the refused delete must not have removed the ledger ref");

    // ── REPORT ──────────────────────────────────────────────────────────────────────────────────
    const fmtEval = (e) => `{rev=${e.revision.slice(0, 12)}… peers=[${e.peerIds.join(", ")}] verdict=${e.verdict} expansions=${e.expansions}}`;
    const lines = [
      `REPORT concurrent-local-arm: ledger-ref=refs/heads/claim-ledger base-revision=${baseState.revision.slice(0, 12)}… claimants=[${outcomes.map((o) => o.taskId).join(", ")}] shared-touches=[${touches.join(", ")}] repo=${w.ledger} (bare, created by this test under os.tmpdir())`,
      `REPORT cas-miss: loser=${loser.taskId} misses=${loser.result.cost.casMisses} snapshot-reads=${loser.result.cost.snapshotReads} cas-attempts=${loser.result.cost.casAttempts} evaluations=[${loser.result.evaluations.map(fmtEval).join(" ")}] verdict=${loser.result.verdict} [${loser.result.reason}]`,
      `REPORT cas-winner: ${winner.taskId} verdict=${winner.result.verdict} reads=${winner.result.cost.snapshotReads} cas=${winner.result.cost.casAttempts} ledger-entries-after=[${finalState.entries.map((e) => e.id).join(", ")}]`,
      `REPORT cas-boundary-measured: one ref, one CAS per admission, a miss re-reads the COMPLETE snapshot and re-evaluates Touches — the re-evaluation is the candidate policy's cost, and the ref is its shared write point`,
      `REPORT atomicity-scope: this arm proves the CAS boundary on an isolated local bare repo only; the shared-remote boundary itself is exercised end-to-end by plugin/test/claim-protocol-concurrency.test.mjs (gap-claim-atomic-admission) and plugin/test/claim-overlap-race.test.mjs`,
      `REPORT no-production-side-effects: pushes=${pushCount} deletes=${deleteAttempts} reclaims=${reclaimRefs} violations=${violations.length} git-invocations=${auditLines.length} (all under ${w.root}; the only spawned adapter cannot push/delete/reclaim — its source is asserted)`,
      `REPORT guard-negative-control: push-refused=exit ${push.status} delete-refused=exit ${del.status} violations-recorded=${postControl.length} ledger-ref-unchanged=true`,
    ];
    for (const line of lines) console.log(line);
    const text = lines.join("\n");
    assert.match(text, /REPORT cas-miss: loser=shadow-race-[ab] misses=1 snapshot-reads=2 cas-attempts=1 evaluations=\[\{rev=\S+ peers=\[\] verdict=claimable expansions=0\} \{rev=\S+ peers=\[shadow-race-[ab]\] verdict=touches-overlap expansions=[2-9]\d*\}\].*verdict=touches-overlap/);
    assert.match(text, /REPORT no-production-side-effects: pushes=0 deletes=0 reclaims=0 violations=0/);
    assert.match(text, /REPORT guard-negative-control: push-refused=exit 97 delete-refused=exit 97/);
    assert.match(text, /REPORT atomicity-scope: .*claim-protocol-concurrency.test.mjs/);
  }
  assert.ok(outcomes && outcomes.length === 2, "the concurrent arm must have run both claimants");
});

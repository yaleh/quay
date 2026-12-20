// @test-group engine
// gap-claim-owner-generation-fencing — the OWNER-GENERATION FENCE on shared-remote claim release
// (goal AC-1026: "reclaim advances owner identity/generation; a late release carrying the prior
// identity is refused without deleting the new owner's claim; current-owner release succeeds").
//
// THE DEFECT THIS FILE PROVES CLOSED: the old release path checked that `task/<id>` existed and
// then issued an UNQUALIFIED delete. A machine whose claim had been RECLAIMED by another machine
// could therefore come back and delete the replacement claim (and drop its canonical entry).
// Ownership was never compared — "a marker exists" was treated as "you own it".
//
// WHAT IS MEASURED, and with what: the REAL production entry points
//     bash plugin/scripts/claim-task.sh  <id> …            (admission)
//     bash plugin/scripts/claim-task.sh  --reclaim <id> …  (takeover, generation++)
//     bash plugin/scripts/release-task.sh <id> …           (owner-fenced release)
// against a bare remote THIS TEST creates under os.tmpdir(), through a PATH `git` shim that
//   • GUARDS every ls-remote/fetch/push: a remote outside the test-created bare repo is exit 97,
//     recorded as a violation (AC3 — isolation is structural, not promised);
//   • AUDITS every invocation, so "how many deletes ran" and "which oid was leased" are read from
//     the shim's own log rather than inferred;
//   • PARKS a delete push at a barrier (QUAY_OF_BARRIER), which is what makes the stale-release /
//     reclaim race deterministic: the release's lease is computed, the reclaim completes, and only
//     then is the delete allowed to run — and be refused;
//   • FAULTS a delete DEFINITELY (never executed) or AMBIGUOUSLY (executed, then the response is
//     "lost"), the only way to produce those two transport arms from outside the process.
//
// WHAT EACH ARM PROVES:
//   AC1  current-owner release succeeds (explicit identity, and the per-clone owner record);
//        a stale owner's release is REFUSED with the replacement's marker and canonical entry
//        untouched and zero deletes attempted; a stale-release/reclaim race preserves the NEW
//        owner's claim identity (the leased delete is rejected, the new marker survives).
//   AC2  remote errors: a definite transport failure exits 2 and changes nothing (then recovers);
//        an ambiguous delete (applied, response lost) is reconciled from the remote; an
//        unreachable remote exits 2 with the cause on stderr. THE LANDING-BOUNDARY INVENTORY:
//        every file on the claim/integration path is scanned for claim-identity consumption; none
//        is found, so the guarantee asserted here is RELEASE-ONLY and the report says so — worker
//        output and landing are NOT fenced by this mechanism, and the scanner is proven able to
//        fire (positive control on claim-task.ts) so the zero is a reading, not an empty loop.
//   AC3  every remote touched is a bare repo this test created under os.tmpdir(); the guard's
//        negative control (a different test-created bare repo) is refused, and no production
//        remote URL or production claim/release/reclaim/delete is ever named.
//
// ISOLATION (test-isolation contract): per-run mkdtemp roots, per-machine HOME, no fixed path, no
// network remote, no production ref touched, no build artifact.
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
import { CLAIM_LEDGER_REF, CLAIM_LEDGER_FILE, decodeLedger } from "../scripts/claim-task.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTaskSh = join(repoRoot, "plugin", "scripts", "claim-task.sh");
const releaseTaskSh = join(repoRoot, "plugin", "scripts", "release-task.sh");
const claimTaskTs = join(repoRoot, "plugin", "scripts", "claim-task.ts");

// Real git resolved ONCE, before any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim is installed (got '${REAL_GIT}')`);
const TMP_REAL = realpathSync(tmpdir());

// Flushed before each world is deleted; AC3 asserts over the union.
const guard = { worlds: [], runs: [] };

function shq(p) {
  return `'${String(p).replace(/'/g, `'\\''`)}'`;
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
}

function makeTmp(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), `claim-of-${prefix}-`)));
}

// ── the git shim: remote guard + audit + delete barrier + two injectable delete faults ─────────

/**
 * Bash source of the PATH `git` shim. Mechanical only — no claim logic:
 *   GUARD    ls-remote/fetch/push: the remote must resolve to THIS test's bare repo. A remote that
 *            EXISTS elsewhere is exit 97 + `violation:`; a NONEXISTENT path is passed through (it
 *            is inert — git itself reports "does not appear to be a git repository", which is the
 *            unreachable-remote arm). Non-local URLs are refused outright.
 *   AUDIT    every invocation appends `git <sub> <remote> :: <argv>`.
 *   BARRIER  push --delete parks at `$QUAY_OF_BARRIER/delete-reached.$$` until `delete-go` exists.
 *   FAULTS   QUAY_OF_DELETE_FAULT=definite  → the delete is never executed (exit 128);
 *            QUAY_OF_DELETE_FAULT=ambiguous → the delete IS executed, then the client is told the
 *            connection broke (exit 128): "applied but the response was lost".
 */
function shimSource(realGit, allowedRemote) {
  return `#!/usr/bin/env bash
set -uo pipefail
REAL_GIT=${shq(realGit)}
ALLOWED=${shq(allowedRemote)}
AUDIT="\${QUAY_OF_AUDIT:-/dev/null}"
B="\${QUAY_OF_BARRIER:-}"
FAULT="\${QUAY_OF_DELETE_FAULT:-}"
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
      if [ ! -e "$cand" ]; then exec "$REAL_GIT" "$@"; fi
      echo "violation: $sub remote outside the test-created bare repo: '$remote' -> '$cand' (allowed '$ALLOWED')" >> "$AUDIT"
      exit 97
    fi
    ;;
esac
echo "git $sub \${remote:-.} :: $*" >> "$AUDIT"
IS_DELETE=0
case "$sub" in
  push) case " $* " in *" --delete "*) IS_DELETE=1 ;; esac ;;
esac
if [ "$IS_DELETE" = "1" ] && [ -n "$B" ]; then
  touch "$B/delete-reached.$$"
  n=0
  while [ ! -e "$B/delete-go" ]; do n=$((n+1)); if [ "$n" -gt 6000 ]; then echo "violation: barrier timeout (delete-go)" >> "$AUDIT"; exit 98; fi; sleep 0.01; done
fi
if [ "$IS_DELETE" = "1" ] && [ "$FAULT" = "definite" ]; then
  echo "fatal: '$remote' does not appear to be a git repository" >&2
  echo "fatal: Could not read from remote repository." >&2
  exit 128
fi
if [ "$IS_DELETE" = "1" ] && [ "$FAULT" = "ambiguous" ]; then
  "$REAL_GIT" "$@" > /dev/null 2>&1
  echo "fatal: the remote end hung up unexpectedly" >&2
  exit 128
fi
exec "$REAL_GIT" "$@"
`;
}

// ── world construction ─────────────────────────────────────────────────────────────────────────

const homeByPath = new Map();

function homeEnv(cwd) {
  const home = homeByPath.get(cwd);
  if (!home) return null;
  return {
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
    GIT_CONFIG_SYSTEM: "/dev/null",
    XDG_CONFIG_HOME: join(home, ".config"),
  };
}

function gitAt(cwd, ...args) {
  const env = homeEnv(cwd);
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", ...(env ? { env: { ...process.env, ...env } } : {}) });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function writeTask(dir, id, touchesLines) {
  mkdirSync(join(dir, "tasks"), { recursive: true });
  writeFileSync(
    join(dir, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ready\n---\n\n## Touches\n\n${touchesLines.map((t) => `- ${t}`).join("\n")}\n`,
    "utf8",
  );
}

/**
 * One world: a test-created bare "shared" repo, two machine clones with SEPARATE HOMEs (two hosts,
 * one shared remote), and the shim. `root` is created at this test's own call site and always
 * removed by `withWorld`.
 */
function makeWorld(prefix, tasks) {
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
  for (const [id, touches] of Object.entries(tasks)) writeTask(a, id, touches);
  assert.equal(gitAt(a, "add", "-A").status, 0);
  assert.equal(gitAt(a, "commit", "-q", "-m", "seed task board").status, 0, "the seed commit must succeed");
  assert.equal(gitAt(a, "push", "-q", "origin", "HEAD:master").status, 0, "the seed push must succeed");
  assert.equal(gitAt(root, "clone", "-q", shared, b).status, 0, "clone machine B");
  gitAt(b, "config", "user.name", "machine-b");
  gitAt(b, "config", "user.email", "b@example.com");

  const shimDir = join(root, "shim-bin");
  mkdirSync(shimDir, { recursive: true });
  const auditFile = join(root, "git-guard-audit.log");
  writeFileSync(auditFile, "");
  const sharedReal = realpathSync(shared);
  writeFileSync(join(shimDir, "git"), shimSource(REAL_GIT, sharedReal), "utf8");
  chmodSync(join(shimDir, "git"), 0o755);
  return { root, shared, sharedReal, a, b, homes, shimDir, auditFile };
}

async function withWorld(prefix, tasks, fn) {
  const w = makeWorld(prefix, tasks);
  try {
    await fn(w);
  } finally {
    try {
      const lines = readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
      guard.worlds.push({
        root: w.root,
        shared: w.sharedReal,
        bare: spawnSync("git", ["-C", w.sharedReal, "rev-parse", "--is-bare-repository"], { encoding: "utf8" }).stdout.trim(),
        gitInvocations: lines.length,
        guardable: lines.filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length,
        violations: lines.filter((l) => l.startsWith("violation:")),
      });
    } catch {
      /* the audit is best-effort once a test already failed */
    }
    cleanup(w.root);
  }
}

// ── running the real entry points ───────────────────────────────────────────────────────────────

function machineEnv(w, machine, extra = {}) {
  const base = homeEnv(w[machine]) ?? {};
  const env = { ...process.env, ...base, PATH: `${w.shimDir}:${process.env.PATH}`, QUAY_OF_AUDIT: w.auditFile, ...extra };
  delete env.QUAY_CLAIM_REMOTE; // no arm may inherit a configured claim remote
  if (!extra.QUAY_OF_BARRIER) delete env.QUAY_OF_BARRIER;
  if (!extra.QUAY_OF_DELETE_FAULT) delete env.QUAY_OF_DELETE_FAULT;
  return env;
}

function claimArgs(w, machine, id, extra = []) {
  return [claimTaskSh, id, "--root", w[machine], "--remote", w.shared, "--check-touches", "--json", ...extra];
}

function releaseArgs(w, machine, id, extra = []) {
  return [releaseTaskSh, id, "--root", w[machine], "--remote", w.shared, "--json", ...extra];
}

const BACKDATE = { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" };

/** Run one claim to completion; returns {status, stdout, stderr, report}. */
function claim(w, machine, id, { backdate = false, extra = [] } = {}) {
  const res = spawnSync("bash", claimArgs(w, machine, id, extra), {
    encoding: "utf8",
    env: machineEnv(w, machine, backdate ? BACKDATE : {}),
  });
  guard.runs.push({ kind: "claim", machine, id, argv: claimArgs(w, machine, id, extra), worldRoot: w.root });
  return { ...res, report: parseReport(res.stdout) };
}

/** Run one reclaim to completion. */
function reclaim(w, machine, id, { staleAfter = 6 } = {}) {
  const argv = [claimTaskSh, "--reclaim", id, "--root", w[machine], "--remote", w.shared, "--stale-after", String(staleAfter), "--json"];
  const res = spawnSync("bash", argv, { encoding: "utf8", env: machineEnv(w, machine) });
  guard.runs.push({ kind: "reclaim", machine, id, argv, worldRoot: w.root });
  return { ...res, report: parseReport(res.stdout) };
}

/** Run one release to completion (optionally with the shim's delete barrier/fault env). */
function release(w, machine, id, { extra = [], env = {}, async = false } = {}) {
  const args = releaseArgs(w, machine, id, extra);
  guard.runs.push({ kind: "release", machine, id, argv: args, worldRoot: w.root });
  if (async) {
    return new Promise((resolvePromise) => {
      const child = spawn("bash", args, { env: machineEnv(w, machine, env), encoding: "utf8" });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => { stdout += d; });
      child.stderr.on("data", (d) => { stderr += d; });
      child.on("close", (code) => resolvePromise({ status: code, stdout, stderr, report: parseReport(stdout) }));
    });
  }
  const res = spawnSync("bash", args, { encoding: "utf8", env: machineEnv(w, machine, env) });
  return { ...res, report: parseReport(res.stdout) };
}

/** The adapter's report: in --json mode its stdout holds exactly one JSON line. */
function parseReport(stdout) {
  const line = String(stdout).split("\n").map((s) => s.trim()).find((l) => l.startsWith("{"));
  if (!line) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function auditLines(w) {
  return readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
}

function deletePushes(w, id) {
  return auditLines(w).filter((l) => /^git push /.test(l) && l.includes(" --delete ") && l.includes(`refs/heads/task/${id}`));
}

/** Every remote ref on the test-created bare repo (read without the shim: no barrier). */
function remoteRefs(w) {
  const r = spawnSync("git", ["-C", w.a, "ls-remote", "--heads", w.shared], { encoding: "utf8", env: { ...process.env, ...homeEnv(w.a) } });
  assert.equal(r.status, 0, `ls-remote of the test remote must succeed: ${r.stderr}`);
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean).map((l) => l.split("\t")[1]).sort();
}

function markerOid(w, id) {
  const ref = spawnSync("git", ["-C", w.a, "ls-remote", "--heads", w.shared, `refs/heads/task/${id}`], {
    encoding: "utf8",
    env: { ...process.env, ...homeEnv(w.a) },
  });
  assert.equal(ref.status, 0, `marker lookup must succeed: ${ref.stderr}`);
  const line = ref.stdout.trim();
  return line ? line.split("\t")[0] : null;
}

/** The marker commit's subject and author date (read from the test-created remote). */
function markerCommit(w, id) {
  const fetched = spawnSync("git", ["-C", w.a, "fetch", "-q", w.shared, `refs/heads/task/${id}`], {
    encoding: "utf8",
    env: { ...process.env, ...homeEnv(w.a) },
  });
  assert.equal(fetched.status, 0, `marker fetch must succeed: ${fetched.stderr}`);
  const shown = spawnSync("git", ["-C", w.a, "log", "-1", "--format=%s%n%at", "FETCH_HEAD"], {
    encoding: "utf8",
    env: { ...process.env, ...homeEnv(w.a) },
  });
  assert.equal(shown.status, 0, `marker log must succeed: ${shown.stderr}`);
  const [subject, at] = shown.stdout.split("\n");
  return { subject, authorDate: Number(at) };
}

/** The canonical claim-state document (decoded), or null when the ref does not exist. */
function ledgerEntries(w) {
  const ref = remoteRefs(w).includes(CLAIM_LEDGER_REF);
  if (!ref) return null;
  const fetched = spawnSync("git", ["-C", w.a, "fetch", "-q", w.shared, CLAIM_LEDGER_REF], {
    encoding: "utf8",
    env: { ...process.env, ...homeEnv(w.a) },
  });
  assert.equal(fetched.status, 0, `the canonical ref must be fetchable: ${fetched.stderr}`);
  const shown = spawnSync("git", ["-C", w.a, "show", `FETCH_HEAD:${CLAIM_LEDGER_FILE}`], {
    encoding: "utf8",
    env: { ...process.env, ...homeEnv(w.a) },
  });
  assert.equal(shown.status, 0, `the ledger document must be readable: ${shown.stderr}`);
  return decodeLedger(shown.stdout);
}

function ownerRecord(w, machine, id) {
  const p = join(w[machine], ".git", "quay-claim-owner", `${id}.json`);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8"));
}

async function waitFor(predicate, label, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`barrier timeout: ${label}`);
}

function countFiles(dir, prefix) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => f.startsWith(prefix)).length;
}

// ── AC1: current-owner release, stale-owner refusal, and the stale-release/reclaim race ────────

test("AC1 current-owner release succeeds — the identity the claim returned is what releases it", async () => {
  await withWorld("current", { "fence-current": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-current", { backdate: true });
    assert.equal(c.status, 0, `the claim must succeed: ${c.stdout}${c.stderr}`);
    assert.equal(c.report.admitted, true);
    assert.equal(c.report.generation, 1, "a first admission is generation 1");
    assert.match(String(c.report.owner), /^.{8,}$/, "the claim must return an owner identity");
    const oidA = markerOid(w, "fence-current");
    assert.ok(oidA, "the claim publishes the marker");
    const marker = markerCommit(w, "fence-current");
    assert.match(marker.subject, new RegExp(`^quay-claim fence-current generation=1 owner=${c.report.owner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), "the marker records the generation and owner the entry names");
    assert.deepEqual(ledgerEntries(w).map((e) => [e.id, e.generation, e.admissionToken]), [["fence-current", 1, c.report.owner]], "the canonical entry carries the same identity");
    const rec = ownerRecord(w, "a", "fence-current");
    assert.deepEqual([rec.generation, rec.owner], [1, c.report.owner], "the claiming clone recorded the identity it was given");

    // ── a machine that never claimed and presents NO identity cannot release ──────────────────
    const anonymous = release(w, "b", "fence-current");
    assert.equal(anonymous.status, 2, `an unverifiable release must exit 2 (got ${anonymous.status}: ${anonymous.stdout}${anonymous.stderr})`);
    assert.equal(anonymous.report?.definite, true, "and it is reported as 'could not evaluate', not as a verdict");
    assert.match(anonymous.stderr, /cannot prove ownership/, "the cause names the missing identity");
    assert.equal(markerOid(w, "fence-current"), oidA, "nothing was deleted");
    assert.deepEqual(deletePushes(w, "fence-current"), [], "no delete was even attempted");

    // ── the current owner releases, using the per-clone owner record ──────────────────────────
    const rel = release(w, "a", "fence-current");
    assert.equal(rel.status, 0, `the current owner's release must succeed: ${rel.stdout}${rel.stderr}`);
    assert.equal(rel.report.verdict, "released");
    assert.equal(rel.report.generation, 1);
    assert.equal(markerOid(w, "fence-current"), null, "the marker is gone");
    assert.deepEqual(ledgerEntries(w) ?? [], [], "the canonical entry is dropped");
    assert.equal(ownerRecord(w, "a", "fence-current"), null, "the owner record is cleared after a completed release");
    const deletes = deletePushes(w, "fence-current");
    assert.equal(deletes.length, 1, "exactly ONE delete push was attempted");
    assert.match(deletes[0], new RegExp(`--force-with-lease=refs/heads/task/fence-current:${oidA}`), "the delete was LEASED on the exact marker oid that was verified");
    assert.deepEqual(remoteRefs(w).filter((r) => !r.startsWith("refs/heads/task/") && r !== CLAIM_LEDGER_REF), ["refs/heads/master"], "no other ref was touched");
  });
});

test("AC1 explicit identity releases across machines — the fence is the identity, not the clone", async () => {
  await withWorld("explicit", { "fence-explicit": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-explicit");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    // Machine B never claimed, so it has NO owner record — the identity is carried explicitly.
    assert.equal(ownerRecord(w, "b", "fence-explicit"), null);
    const rel = release(w, "b", "fence-explicit", { extra: ["--owner", c.report.owner, "--generation", "1"] });
    assert.equal(rel.status, 0, `an explicit correct identity must release from any clone: ${rel.stdout}${rel.stderr}`);
    assert.equal(markerOid(w, "fence-explicit"), null);
    assert.deepEqual(ledgerEntries(w) ?? [], []);
  });
});

test("AC1 stale-owner release is REFUSED — the replacement's marker and canonical entry are untouched", async () => {
  await withWorld("staleowner", { "fence-stale": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    // A claims with a BACKDATED marker, so B may legitimately reclaim it.
    const c = claim(w, "a", "fence-stale", { backdate: true });
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const oidA = markerOid(w, "fence-stale");
    assert.equal(c.report.generation, 1);

    const rec = reclaim(w, "b", "fence-stale");
    assert.equal(rec.status, 0, `B's stale reclaim must succeed: ${rec.stdout}${rec.stderr}`);
    assert.equal(rec.report.generation, 2, "reclaim ADVANCES the owner generation");
    assert.notEqual(rec.report.owner, c.report.owner, "reclaim ROTATES the owner identity");
    const oidB = markerOid(w, "fence-stale");
    assert.ok(oidB && oidB !== oidA, "the replacement marker is a different commit");
    const markerB = markerCommit(w, "fence-stale");
    assert.match(markerB.subject, /^quay-claim fence-stale generation=2 owner=/, "the replacement marker records generation 2");
    assert.deepEqual(ledgerEntries(w).map((e) => [e.id, e.generation, e.admissionToken]), [["fence-stale", 2, rec.report.owner]], "the canonical entry belongs to the new generation");
    assert.deepEqual([ownerRecord(w, "b", "fence-stale").generation, ownerRecord(w, "b", "fence-stale").owner], [2, rec.report.owner], "B recorded the identity it was given");

    // A is now a FORMER owner. Its late release carries its own (stale) record.
    const stale = release(w, "a", "fence-stale");
    assert.equal(stale.status, 1, `a stale-owner release must be REFUSED (got ${stale.status}: ${stale.stdout}${stale.stderr})`);
    assert.equal(stale.report.verdict, "release-refused");
    assert.equal(stale.report.staleOwner, true);
    assert.equal(stale.report.markerUntouched, true);
    assert.equal(stale.report.generation, 2, "the refusal names the generation that actually holds the claim");
    assert.match(stale.stdout, /stale-owner/);

    // The replacement claim is byte-identical: same marker oid, same generation/token, no delete.
    assert.equal(markerOid(w, "fence-stale"), oidB, "the replacement marker was NOT deleted");
    assert.deepEqual(ledgerEntries(w).map((e) => [e.id, e.generation, e.admissionToken]), [["fence-stale", 2, rec.report.owner]], "the replacement entry was NOT dropped");
    assert.deepEqual(deletePushes(w, "fence-stale"), [], "a refused release attempts ZERO deletes");
    assert.deepEqual(ownerRecord(w, "b", "fence-stale").owner, rec.report.owner, "the new owner's identity record survives");

    // The CURRENT owner can still release normally afterwards.
    const current = release(w, "b", "fence-stale");
    assert.equal(current.status, 0, `the current owner's release must still work: ${current.stdout}${current.stderr}`);
    assert.equal(markerOid(w, "fence-stale"), null);
    assert.deepEqual(ledgerEntries(w) ?? [], []);
  });
});

test("AC1 stale-release/reclaim race: the leased delete is rejected and the NEW owner's claim survives", async () => {
  await withWorld("race", { "fence-race": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-race", { backdate: true });
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const oidA = markerOid(w, "fence-race");

    // Park A's delete AFTER it has verified everything and computed its lease.
    const barrier = join(w.root, "barrier-race");
    mkdirSync(barrier, { recursive: true });
    const pending = release(w, "a", "fence-race", { async: true, env: { QUAY_OF_BARRIER: barrier } });
    await waitFor(() => countFiles(barrier, "delete-reached") >= 1, "A's delete push reaches the barrier");
    assert.equal(markerOid(w, "fence-race"), oidA, "A's lease targets the marker it observed");

    // While A is parked, B reclaims the (still backdated) claim to completion.
    const rec = reclaim(w, "b", "fence-race");
    assert.equal(rec.status, 0, `the reclaim must complete during the race: ${rec.stdout}${rec.stderr}`);
    assert.equal(rec.report.generation, 2);
    const oidB = markerOid(w, "fence-race");
    assert.ok(oidB && oidB !== oidA, "the reclaim republished the marker");

    // Release the parked delete: its lease names oidA, the remote now holds oidB ⇒ REJECTED.
    writeFileSync(join(barrier, "delete-go"), "");
    const raced = await pending;
    assert.equal(raced.status, 1, `the raced stale release must be refused (got ${raced.status}: ${raced.stdout}${raced.stderr})`);
    assert.equal(raced.report.verdict, "release-failed");
    assert.equal(raced.report.markerUntouched, true);

    // The new owner's claim identity is EXACTLY what the reclaim published.
    assert.equal(markerOid(w, "fence-race"), oidB, "the new owner's marker survived the stale delete");
    assert.deepEqual(ledgerEntries(w).map((e) => [e.id, e.generation, e.admissionToken]), [["fence-race", 2, rec.report.owner]], "the new owner's canonical entry survived");
    const deletes = deletePushes(w, "fence-race");
    assert.equal(deletes.length, 1, "the stale release attempted exactly one delete");
    assert.match(deletes[0], new RegExp(`--force-with-lease=refs/heads/task/fence-race:${oidA}`), "…and it was leased on the OLD oid, which is why the server refused it");
    assert.match(`${raced.stdout}${raced.stderr}`, /changed concurrently|leases differ|rejected/, "the refusal names the moved marker");

    // And the new owner releases cleanly afterwards.
    const current = release(w, "b", "fence-race");
    assert.equal(current.status, 0, `the new owner must be able to release: ${current.stdout}${current.stderr}`);
    assert.equal(markerOid(w, "fence-race"), null);
  });
});

// ── AC2: transport failure, ambiguous reconcile, recovery, and the landing-boundary inventory ──

test("AC2 remote errors: a definite delete failure changes nothing and a later release recovers", async () => {
  await withWorld("definite", { "fence-def": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-def");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const oid = markerOid(w, "fence-def");

    const failed = release(w, "a", "fence-def", { env: { QUAY_OF_DELETE_FAULT: "definite" } });
    assert.equal(failed.status, 2, `a definite delete failure must exit 2 (got ${failed.status}: ${failed.stdout}${failed.stderr})`);
    assert.equal(failed.report?.definite, true);
    assert.equal(failed.report?.verdict, "remote-failure");
    assert.match(failed.stderr, /remote-failure/, "the cause reaches stderr in --json mode too");
    assert.equal(markerOid(w, "fence-def"), oid, "the marker is untouched");
    assert.deepEqual(ledgerEntries(w).map((e) => [e.id, e.generation]), [["fence-def", 1]], "the canonical entry is untouched");

    // RECOVERY: the same owner releases again once the transport works.
    const recovered = release(w, "a", "fence-def");
    assert.equal(recovered.status, 0, `the retry must recover: ${recovered.stdout}${recovered.stderr}`);
    assert.equal(markerOid(w, "fence-def"), null);
    assert.deepEqual(ledgerEntries(w) ?? [], []);
  });
});

test("AC2 ambiguous delete (applied, response lost) is reconciled from the remote — never a blind success or a stuck claim", async () => {
  await withWorld("ambiguous", { "fence-amb": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-amb");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const oid = markerOid(w, "fence-amb");

    const rel = release(w, "a", "fence-amb", { env: { QUAY_OF_DELETE_FAULT: "ambiguous" } });
    assert.equal(rel.status, 0, `an applied-but-unacknowledged delete must end released (got ${rel.status}: ${rel.stdout}${rel.stderr})`);
    assert.equal(rel.report.verdict, "released");
    assert.equal(rel.report.marker, "deleted", "the marker is reported deleted only because the remote was READ and it is gone");
    assert.equal(markerOid(w, "fence-amb"), null, "the delete did land");
    assert.deepEqual(ledgerEntries(w) ?? [], [], "the canonical entry was dropped after the reconcile read");
    const deletes = deletePushes(w, "fence-amb");
    assert.equal(deletes.length, 1, "exactly ONE delete executed (the ambiguous arm applied it once)");
    assert.match(deletes[0], new RegExp(`--force-with-lease=refs/heads/task/fence-amb:${oid}`));
  });
});

test("AC2 an unreachable remote exits 2 with the cause on stderr and changes nothing", async () => {
  await withWorld("unreach", { "fence-gone": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-gone");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const oid = markerOid(w, "fence-gone");
    const missing = join(w.root, "gone.git");
    const argv = [releaseTaskSh, "fence-gone", "--root", w.a, "--remote", missing, "--json"];
    const res = spawnSync("bash", argv, { encoding: "utf8", env: machineEnv(w, "a") });
    guard.runs.push({ kind: "release", machine: "a", id: "fence-gone", argv, worldRoot: w.root });
    assert.equal(res.status, 2, `an unreachable remote must exit 2 (got ${res.status}: ${res.stdout}${res.stderr})`);
    assert.match(res.stderr, /remote-failure/, "the cause names the failure class");
    assert.equal(markerOid(w, "fence-gone"), oid, "the real remote is untouched");
    assert.deepEqual(ledgerEntries(w).map((e) => e.id), ["fence-gone"]);
    // RECOVERY against the real remote.
    const recovered = release(w, "a", "fence-gone");
    assert.equal(recovered.status, 0, `${recovered.stdout}${recovered.stderr}`);
    assert.equal(markerOid(w, "fence-gone"), null);
  });
});

/**
 * THE CLAIM/INTEGRATION PATH, named explicitly (never a directory walk, so adding a test cannot
 * silently widen this inventory). These are the files where worker output becomes landed work.
 */
const LANDING_PATH = [
  "plugin/scripts/integration-batch-merge.ts", // the batch/fan-in merge implementation
  "plugin/scripts/integration-batch-merge.sh", // its thin entry
  "plugin/scripts/worker-driver.ts", // worker output + mechanical fan-in driver
];

/** Claim-protocol-specific tokens. NOT `task/<id>` — that namespace is also a LOCAL branch name. */
const CLAIM_IDENTITY_TOKENS = ["CLAIM_LEDGER_REF", "quay/claim-ledger", "claim-task", "release-task", "admissionToken", "quay-claim-owner"];

function consumesClaimIdentity(source) {
  return CLAIM_IDENTITY_TOKENS.filter((t) => source.includes(t));
}

test("AC2 landing-boundary inventory: NO claim-backed landing boundary exists — the proven guarantee is release-only", async () => {
  await withWorld("landing", { "fence-land": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    // A live claim so the inventory is taken over a real claim lifecycle, not an empty board.
    const c = claim(w, "a", "fence-land");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);

    const inventory = LANDING_PATH.map((rel) => {
      const abs = join(repoRoot, rel);
      assert.ok(existsSync(abs), `the inventory must READ the claim/integration path file ${rel} (a missing file is not-evaluated, never "absent")`);
      const src = readFileSync(abs, "utf8");
      assert.ok(src.length > 1000, `${rel} must be a real source file (read ${src.length} bytes) — a stub would make the scan vacuous`);
      const hits = consumesClaimIdentity(src);
      if (hits.length > 0) {
        // If a claim-backed landing boundary ever appears, THIS is where generation validation is
        // required: the file must consume the identity AND compare its generation, not just exist.
        assert.ok(/generation/.test(src), `${rel} consumes claim identity (${hits.join(", ")}) but never mentions generation — a claim-backed landing boundary must validate it`);
      }
      return { rel, bytes: src.length, hits };
    });
    const hitFiles = inventory.filter((i) => i.hits.length > 0);

    // POSITIVE CONTROL: the predicate must be able to fire, or the zero above is an empty loop.
    const producer = readFileSync(claimTaskTs, "utf8");
    assert.ok(consumesClaimIdentity(producer).length >= 3, "the scanner must find the claim identity in the producer itself (positive control)");

    // The landing path's `task/<id>` strings are LOCAL branch names, not the remote claim marker.
    const driver = readFileSync(join(repoRoot, "plugin/scripts/worker-driver.ts"), "utf8");
    assert.ok(/refs\/heads\/task\//.test(driver), "worker-driver does handle a LOCAL task/<id> branch — so its zero claim-token hits are a measured distinction, not an unread file");
    assert.deepEqual(consumesClaimIdentity(driver), [], "…and none of those are the canonical claim identity");

    // REPORT — the scope boundary is stated, not implied.
    const report = [
      `REPORT claim-identity-scope: release-only (the owner-generation fence lives in the shared-remote claim protocol)`,
      `REPORT landing-boundary-inventory: scanned=${inventory.length} [${inventory.map((i) => `${i.rel}:${i.bytes}B:hits=${i.hits.length}`).join(" | ")}]`,
      `REPORT landing-boundaries-found: ${hitFiles.length}${hitFiles.length ? ` (${hitFiles.map((i) => i.rel).join(", ")})` : " — no file on the claim/integration path consumes the claim identity"}`,
      `REPORT not-fenced: worker output and landing are NOT fenced by owner generation — this task proves remote claim RELEASE only, exactly as the inventory shows; no generation is validated at a landing boundary because no landing boundary reads a claim at all`,
      `REPORT positive-control: the same scanner finds ${consumesClaimIdentity(producer).join(", ")} in claim-task.ts`,
    ];
    for (const line of report) console.log(line);
    const text = report.join("\n");
    assert.match(text, /REPORT claim-identity-scope: release-only/);
    assert.match(text, /REPORT landing-boundaries-found: 0 — no file on the claim\/integration path consumes the claim identity/);
    assert.match(text, /REPORT not-fenced: worker output and landing are NOT fenced/);
    assert.equal(hitFiles.length, 0, "the inventory result this task relies on: no claim-backed landing boundary exists");

    // Finish the lifecycle on the isolated remote so this arm also exercises a real release.
    const rel = release(w, "a", "fence-land");
    assert.equal(rel.status, 0, `${rel.stdout}${rel.stderr}`);
  });
});

// ── AC3: isolation — every remote is a test-created bare repo under os.tmpdir() ───────────────

test("AC3 isolation: every remote touched is a bare repo this test created; the guard's refusal can fail", async () => {
  await withWorld("isolate", { "fence-iso": ["plugin/scripts/claim-task.ts"] }, async (w) => {
    const c = claim(w, "a", "fence-iso");
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
    const r = release(w, "a", "fence-iso");
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);

    assert.equal(realpathSync(w.shared), w.sharedReal);
    assert.ok(w.sharedReal.startsWith(TMP_REAL + sep), "the bare remote lives under os.tmpdir()");
    assert.equal(spawnSync("git", ["-C", w.sharedReal, "rev-parse", "--is-bare-repository"], { encoding: "utf8" }).stdout.trim(), "true");
    assert.deepEqual(auditLines(w).filter((l) => l.startsWith("violation:")), [], "zero remote-scope violations in this world");
    assert.ok(auditLines(w).filter((l) => /^git (ls-remote|fetch|push) /.test(l)).length >= 2, "the shim mediated this world's remote commands (non-vacuity)");
    assert.deepEqual(remoteRefs(w), ["refs/heads/master", CLAIM_LEDGER_REF], "the canonical ref remains; the claim marker is released");
  });

  // Production remotes configured in THIS checkout must never be named by any run.
  const remoteOut = spawnSync("git", ["-C", repoRoot, "remote", "-v"], { encoding: "utf8" }).stdout ?? "";
  const productionUrls = remoteOut.split("\n").map((l) => l.trim().split(/\s+/)[1]).filter(Boolean);

  assert.ok(guard.worlds.length >= 1, `the guard must cover every world this file built (got ${guard.worlds.length})`);
  assert.ok(guard.runs.length >= 1, `every production entry-point run must be recorded (got ${guard.runs.length})`);
  for (const world of guard.worlds) {
    assert.ok(world.shared.startsWith(TMP_REAL + sep), `the remote must live under os.tmpdir(): ${world.shared}`);
    assert.ok(world.root.startsWith(TMP_REAL + sep), `the world root must live under os.tmpdir(): ${world.root}`);
    assert.equal(world.bare, "true", `the remote must be a BARE repo this test created: ${world.shared}`);
    assert.deepEqual(world.violations, [], `zero remote-scope violations: ${JSON.stringify(world.violations)}`);
    assert.ok(world.guardable >= 2, `every world must show mediated remote commands (got ${world.guardable})`);
  }
  for (const run of guard.runs) {
    const remoteIdx = run.argv.indexOf("--remote");
    const remote = remoteIdx >= 0 ? run.argv[remoteIdx + 1] : null;
    assert.ok(remote, `every run must name an explicit --remote: ${run.argv.join(" ")}`);
    assert.ok(remote.startsWith(run.worldRoot + sep), `every --remote must live inside its own world (${remote} vs ${run.worldRoot})`);
    assert.ok(remote.startsWith(TMP_REAL + sep), `every --remote must be under os.tmpdir() (${remote})`);
    assert.equal(remoteOut.includes(remote), false, "a production remote URL must never appear in a run");
    for (const url of productionUrls) assert.equal(String(remote).includes(url), false, `a configured production remote must never be named (${url})`);
  }
  // NEGATIVE CONTROL (hard rule 4): a different bare repo, created by this test under os.tmpdir()
  // but NOT the allowed remote, must be refused (exit 97) and recorded as a violation.
  const decoyRoot = makeTmp("decoy");
  try {
    const decoy = join(decoyRoot, "decoy.git");
    const allowedElsewhere = join(decoyRoot, "allowed-elsewhere.git");
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", decoy).status, 0);
    assert.equal(gitAt(decoyRoot, "init", "-q", "--bare", allowedElsewhere).status, 0);
    const decoyAudit = join(decoyRoot, "audit.log");
    writeFileSync(decoyAudit, "");
    const shimDir = join(decoyRoot, "shim-bin");
    mkdirSync(shimDir, { recursive: true });
    writeFileSync(join(shimDir, "git"), shimSource(REAL_GIT, realpathSync(allowedElsewhere)), "utf8");
    chmodSync(join(shimDir, "git"), 0o755);
    const env = { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, QUAY_OF_AUDIT: decoyAudit };
    delete env.QUAY_CLAIM_REMOTE;
    const refused = spawnSync("git", ["-C", decoyRoot, "push", "--delete", decoy, "refs/heads/task/x"], { encoding: "utf8", env });
    assert.equal(refused.status, 97, `the shim must refuse a non-allowed remote (exit 97); got ${refused.status}: ${refused.stderr}`);
    const violations = readFileSync(decoyAudit, "utf8").split("\n").filter((l) => l.startsWith("violation:"));
    assert.equal(violations.length, 1, "the refusal must be recorded as a violation");
    assert.match(violations[0], /outside the test-created bare repo/);
    assert.equal(spawnSync("git", ["-C", decoy, "for-each-ref"], { encoding: "utf8" }).stdout.trim(), "", "nothing was written to the refusal target");
  } finally {
    cleanup(decoyRoot);
  }

  const report = [
    `REPORT worlds: ${guard.worlds.map((g) => `${g.shared}(bare=${g.bare},guarded=${g.guardable},violations=${g.violations.length})`).join(" | ")}`,
    `REPORT runs: ${guard.runs.length} production entry-point runs (claim/reclaim/release), every --remote under ${TMP_REAL}, production-remotes-named=0`,
    `REPORT guard-negative-control: a different test-created bare repo is refused (exit 97) and recorded`,
  ];
  for (const line of report) console.log(line);
  assert.match(report.join("\n"), /REPORT runs: \d+ production entry-point runs/);
  assert.match(report.join("\n"), /REPORT guard-negative-control: a different test-created bare repo is refused/);
});

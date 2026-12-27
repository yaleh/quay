// @test-group engine
// GOAL-926 · AC-1038 — the SETTLEMENT + CRASH-RECOVERY carrier.
//   goal: GOAL-926 · criterion: `node --test plugin/test/claim-settlement-recovery.test.mjs`
//   AC-1038 expect: "PASS only when terminal worker outcomes settle/release their exact Claim
//   identity and crash recovery is idempotent, owner-fenced, safe under delayed/duplicate events,
//   and cannot remove a newer generation."
//
// WHAT A "SETTLEMENT" IS HERE. A terminal worker outcome must give back the claim IT was admitted
// with — that attempt's own `(owner token, generation)` pair — and nothing else. The production
// primitive for that act is `plugin/scripts/release-task.sh` → `claim-task.ts --release`, whose
// identity comparison, marker/entry agreement check, oid-leased marker delete and identity-checked
// entry drop are the ONE implementation. This carrier consumes that primitive as the settlement
// mechanism; it does NOT re-implement it and it does NOT change its wire format.
//
// WHAT IS MEASURED, on the REAL entry points, against a bare remote THIS TEST creates under
// os.tmpdir():
//   a  exact-identity settlement — the attempt's own token AND generation releases the claim; the
//      right token with the wrong generation, and the right generation with a foreign token, are
//      both REFUSED with the claim untouched ("a claim exists" is never "you own it");
//   b  crash-recovery IDEMPOTENCY — the same crash event replayed twice takes effect once: the
//      second replay is a no-op (exit 0, "nothing to release"), with the canonical ledger tip, the
//      ledger commit count and the delete-push count all unchanged and the marker not resurrected;
//   c  crash recovery is OWNER-FENCED — after a reclaim advanced the generation, the crashed
//      attempt's recovery is refused and the replacement claim survives; the CURRENT owner's
//      recovery does release (so the fence is not "nobody may settle");
//   d  DELAYED / DUPLICATE events are safe — a delayed duplicate of an already-settled terminal
//      event arriving after a fresh admission (which reuses generation 1 with a NEW token: the
//      generation alone is not an identity) is refused, and a delayed settlement for a task nobody
//      holds writes nothing at all;
//   e  a settlement CANNOT REMOVE a newer generation — zero `push --delete` invocations (read from
//      the shim's audit), an unchanged marker oid and an unchanged ledger tip, plus a POSITIVE
//      CONTROL showing the reading is sensitive (an UNQUALIFIED delete — the pre-fix act — does
//      remove that marker);
//   f  INVENTORY (what this file does NOT prove) — the Worker Driver's terminal-outcome path does
//      not call the release primitive at all today (measured 0 code hits in worker-driver.ts, with
//      a positive control on the primitive's real call site). Green here certifies the SETTLEMENT
//      PRIMITIVE's semantics, not that the driver is wired to it.
//
// NEGATIVE ARMS (AC2 — the same file can be driven red; each injects the DEFECT it guards):
//   QUAY_AC1038_ARMS=settle-wrong-identity   the settlement presents whatever identity is claimed
//        NOW instead of this attempt's own ⇒ a stale attempt settles the newer claim ⇒ arms c/d/e
//        fail (exit 1) with "a crashed attempt's settlement must be REFUSED".
//   QUAY_AC1038_ARMS=replay-double          the crash-event replay re-applies the terminal effect
//        (it re-claims) instead of settling an already-settled claim ⇒ arm b fails (exit 1) with
//        "crash replay applied the terminal effect twice".
//   QUAY_AC1038_ARMS=late-unqualified       the pre-fix release behaviour: an unqualified marker
//        delete, i.e. "a marker exists ⇒ you own it" ⇒ arm e fails (exit 1) with
//        "a late settlement removed a newer generation".
//   Default (no injection) ⇒ exit 0, so the green is not vacuous. Arms are independent: each one
//   only ever substitutes the one defect named above.
//
// ISOLATION (test-isolation contract): per-run mkdtemp roots under os.tmpdir(), per-machine HOME,
// a PATH `git` shim that refuses any ls-remote/fetch/push whose remote is not THIS run's bare repo
// (the guard is structural, not a promise), no production remote named or touched, no build artifact.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLAIM_LEDGER_FILE,
  CLAIM_LEDGER_REF,
  decodeLedger,
  identityMatches,
  markerRef,
  parseMarkerIdentity,
} from "../scripts/claim-task.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTaskSh = join(repoRoot, "plugin", "scripts", "claim-task.sh");
const releaseTaskSh = join(repoRoot, "plugin", "scripts", "release-task.sh");
const workerDriverTs = join(repoRoot, "plugin", "scripts", "worker-driver.ts");
const claimTaskShPath = join(repoRoot, "plugin", "scripts", "claim-task.sh");

// The real git, resolved ONCE before any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim is installed (got '${REAL_GIT}')`);
const TMP_REAL = realpathSync(tmpdir());

// AC2's injection seams. Empty by default: the default path must be GREEN.
const INJECT = new Set(
  String(process.env.QUAY_AC1038_ARMS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
for (const arm of INJECT) {
  assert.ok(
    ["settle-wrong-identity", "replay-double", "late-unqualified"].includes(arm),
    `unknown negative arm '${arm}' (known: settle-wrong-identity, replay-double, late-unqualified)`,
  );
}

/** Every world this run created, flushed before deletion; the isolation arm (AC3) asserts over the union. */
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
  return realpathSync(mkdtempSync(join(tmpdir(), `claim-settle-${prefix}-`)));
}

// ── the git shim: a STRUCTURAL remote guard + an invocation audit ────────────────────────────────
//
// The guard is what makes "this test never wrote to a production remote" a reading instead of a
// promise: every ls-remote / fetch / push whose remote resolves outside THIS run's bare repo is
// exit 97 and recorded as a `violation:` line, which the isolation arm asserts is empty. The audit
// is where "how many `push --delete` did this run actually attempt" comes from — the destructive
// step is COUNTED, not inferred from the outcome.
function shimSource(realGit, allowedRemote) {
  return `#!/usr/bin/env bash
set -uo pipefail
REAL_GIT=${shq(realGit)}
ALLOWED=${shq(allowedRemote)}
AUDIT="\${QUAY_SETTLE_AUDIT:-/dev/null}"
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
      echo "violation: $sub remote outside this run's bare repo: '$remote' -> '$cand' (allowed '$ALLOWED')" >> "$AUDIT"
      exit 97
    fi
    ;;
esac
echo "git $sub \${remote:-.} :: $*" >> "$AUDIT"
exec "$REAL_GIT" "$@"
`;
}

// ── world construction (one shared bare remote + one or two machine clones, separate HOMEs) ─────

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
  const res = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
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
 * one shared remote) and the shim. The task board is seeded in machine A and pushed, so machine B
 * sees the same task files (a claim needs the task file; a release does not).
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
  assert.equal(gitAt(root, "clone", "-q", shared, a).status, 0, "clone machine A from the test-created remote");
  gitAt(a, "config", "user.name", "machine-a");
  gitAt(a, "config", "user.email", "a@example.com");
  for (const [id, touches] of Object.entries(tasks)) writeTask(a, id, touches);
  assert.equal(gitAt(a, "add", "-A").status, 0);
  assert.equal(gitAt(a, "commit", "-q", "-m", "seed task board").status, 0, "the seed commit must succeed");
  assert.equal(gitAt(a, "push", "-q", "origin", "HEAD:master").status, 0, "the seed push must succeed");
  assert.equal(gitAt(root, "clone", "-q", shared, b).status, 0, "clone machine B from the test-created remote");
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

function withWorld(prefix, tasks, fn) {
  const w = makeWorld(prefix, tasks);
  try {
    fn(w);
  } finally {
    try {
      const lines = readFileSync(w.auditFile, "utf8").split("\n").filter(Boolean);
      guard.worlds.push({
        root: w.root,
        shared: w.sharedReal,
        bare: gitAt(w.sharedReal, "rev-parse", "--is-bare-repository").stdout.trim(),
        originUrlA: gitAt(w.a, "config", "--get", "remote.origin.url").stdout.trim(),
        originUrlB: gitAt(w.b, "config", "--get", "remote.origin.url").stdout.trim(),
        gitInvocations: lines.length,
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
  const env = { ...process.env, ...base, PATH: `${w.shimDir}:${process.env.PATH}`, QUAY_SETTLE_AUDIT: w.auditFile, ...extra };
  delete env.QUAY_CLAIM_REMOTE; // no arm may inherit a configured claim remote
  return env;
}

/** The adapter's report: in `--json` mode its stdout holds exactly one JSON line. */
function parseReport(stdout) {
  const line = String(stdout).split("\n").map((s) => s.trim()).find((l) => l.startsWith("{"));
  if (!line) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function claim(w, machine, id) {
  const argv = [claimTaskSh, id, "--root", w[machine], "--remote", w.shared, "--json"];
  const res = spawnSync("bash", argv, { encoding: "utf8", env: machineEnv(w, machine) });
  guard.runs.push({ kind: "claim", machine, id, argv, worldRoot: w.root });
  return { ...res, report: parseReport(res.stdout) };
}

function reclaim(w, machine, id, { staleAfter = 0 } = {}) {
  const argv = [claimTaskSh, "--reclaim", id, "--root", w[machine], "--remote", w.shared, "--stale-after", String(staleAfter), "--json"];
  const res = spawnSync("bash", argv, { encoding: "utf8", env: machineEnv(w, machine) });
  guard.runs.push({ kind: "reclaim", machine, id, argv, worldRoot: w.root });
  return { ...res, report: parseReport(res.stdout) };
}

function release(w, machine, id, { extra = [] } = {}) {
  const argv = [releaseTaskSh, id, "--root", w[machine], "--remote", w.shared, "--json", ...extra];
  const res = spawnSync("bash", argv, { encoding: "utf8", env: machineEnv(w, machine) });
  guard.runs.push({ kind: "release", machine, id, argv, worldRoot: w.root });
  return { ...res, report: parseReport(res.stdout) };
}

/** The identity pair an admission returned — what the attempt (and this clone's owner record) holds. */
function attemptOf(claimResult) {
  const r = claimResult.report;
  assert.ok(r, "the claim adapter must emit a JSON report");
  assert.equal(r.admitted, true, `the claim must be admitted (got verdict '${r.verdict}': ${r.reason})`);
  assert.equal(r.marker, "pushed", `the claim marker must be published (got '${r.marker}')`);
  return { id: r.task, identity: { owner: r.owner, generation: r.generation } };
}

/**
 * THE TERMINAL-OUTCOME SETTLEMENT of ONE attempt: release the claim THIS attempt was admitted with.
 * The identity is the attempt's own `(token, generation)` — never "whatever is claimed now".
 */
function settleAttempt(w, machine, id, attempt) {
  if (INJECT.has("late-unqualified")) {
    const current = entryFor(w, id);
    if (current && !identityMatches(current, attempt.identity)) {
      // THE PRE-FIX DEFECT, injected: "a marker exists" was treated as "you own it", so the release
      // issued an UNQUALIFIED delete and removed a replacement claim. Reproduced with real git.
      const del = spawnSync("git", ["-C", w[machine], "push", "-q", "--delete", w.shared, markerRef(id)], {
        encoding: "utf8",
        env: machineEnv(w, machine),
      });
      guard.runs.push({ kind: "unqualified-delete", machine, id, argv: ["git", "push", "--delete"], worldRoot: w.root });
      return {
        status: del.status === 0 ? 0 : 2,
        stdout: `${JSON.stringify({ verdict: "released", reason: `task/${id} released (INJECTED unqualified delete)` })}\n`,
        stderr: del.stderr ?? "",
        report: { verdict: "released", reason: `task/${id} released (INJECTED unqualified delete)`, injected: "late-unqualified" },
      };
    }
  }
  let presented = attempt.identity;
  if (INJECT.has("settle-wrong-identity")) {
    // THE DEFECT, injected: settle "whatever is claimed now" instead of this attempt's identity.
    const current = entryFor(w, id);
    if (current) presented = { owner: current.admissionToken, generation: current.generation };
  }
  return release(w, machine, id, { extra: ["--owner", presented.owner, "--generation", String(presented.generation)] });
}

/**
 * The CRASH-RECOVERY act for a crashed attempt: settle its claim. Replaying the SAME crash event
 * must be a no-op the second time (the claim is already settled) — that is what makes recovery
 * idempotent, and it is measured against the remote's own state, not against a return value.
 */
function crashRecovery(w, machine, id, attempt, { replay = false } = {}) {
  if (replay && INJECT.has("replay-double")) {
    // THE DEFECT, injected: the replay re-applies the terminal effect instead of recognising that
    // the claim is already settled.
    return claim(w, machine, id);
  }
  return settleAttempt(w, machine, id, attempt);
}

// ── DIRECT readings of the remote's state (never through the code under test) ───────────────────

function ledgerTip(w) {
  const r = spawnSync("git", ["-C", w.sharedReal, "rev-parse", "--verify", "--quiet", CLAIM_LEDGER_REF], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function ledgerCommits(w) {
  const tip = ledgerTip(w);
  if (!tip) return 0;
  const r = spawnSync("git", ["-C", w.sharedReal, "rev-list", "--count", tip], { encoding: "utf8" });
  return r.status === 0 ? Number(r.stdout.trim()) : -1;
}

function ledgerEntries(w) {
  const tip = ledgerTip(w);
  if (!tip) return [];
  const r = spawnSync("git", ["-C", w.sharedReal, "show", `${tip}:${CLAIM_LEDGER_FILE}`], { encoding: "utf8" });
  assert.equal(r.status, 0, `the canonical ledger must be readable at ${tip}: ${(r.stderr ?? "").split("\n")[0]}`);
  return decodeLedger(r.stdout);
}

function entryFor(w, id) {
  return ledgerEntries(w).find((e) => e.id === id) ?? null;
}

function markerOid(w, id) {
  const r = spawnSync("git", ["-C", w.sharedReal, "rev-parse", "--verify", "--quiet", markerRef(id)], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function markerIdentity(w, id) {
  const oid = markerOid(w, id);
  if (!oid) return null;
  const r = spawnSync("git", ["-C", w.sharedReal, "log", "-1", "--format=%s", oid], { encoding: "utf8" });
  return parseMarkerIdentity(r.stdout);
}

/** How many `push --delete` this run ATTEMPTED (the shim's audit — a count, not an inference). */
function deletePushCount(w) {
  return readFileSync(w.auditFile, "utf8")
    .split("\n")
    .filter((l) => /^git push \S+ :: .*--delete\b/.test(l)).length;
}

function deletePushCountFor(w, id) {
  return readFileSync(w.auditFile, "utf8")
    .split("\n")
    .filter((l) => /^git push \S+ :: .*--delete\b/.test(l) && l.includes(markerRef(id))).length;
}

// ── a: EXACT-IDENTITY settlement ───────────────────────────────────────────────────────────────

test("AC-1038/a a terminal outcome settles EXACTLY its own Claim identity (token AND generation, not 'some claim')", () => {
  withWorld("exact", { "settle-exact": ["plugin/scripts/settle-exact.ts"] }, (w) => {
    const attempt = attemptOf(claim(w, "a", "settle-exact"));
    const entry0 = entryFor(w, "settle-exact");
    assert.ok(entry0, "AC-1038/a the canonical entry must exist after admission");
    assert.equal(entry0.admissionToken, attempt.identity.owner, "AC-1038/a the entry carries the attempt's own token");
    assert.equal(entry0.generation, attempt.identity.generation, "AC-1038/a the entry carries the attempt's own generation");
    assert.equal(identityMatches(entry0, attempt.identity), true, "AC-1038/a the attempt's own identity matches its entry");
    const m0 = markerOid(w, "settle-exact");
    assert.ok(m0, "AC-1038/a the admission must publish a marker");

    // (i) right token, WRONG generation — a stale cycle counter is not this claim.
    const wrongGen = release(w, "a", "settle-exact", {
      extra: ["--owner", attempt.identity.owner, "--generation", String(attempt.identity.generation + 1)],
    });
    assert.equal(wrongGen.status, 1, "AC-1038/a the right token with the WRONG generation must be refused (exit 1)");
    assert.equal(wrongGen.report?.verdict, "release-refused", "AC-1038/a wrong-generation settlement verdict");
    assert.equal(wrongGen.report?.staleOwner, true, "AC-1038/a wrong-generation settlement must report staleOwner");

    // (ii) right generation, FOREIGN token — another attempt's token is not this claim.
    const foreign = release(w, "a", "settle-exact", {
      extra: ["--owner", "host:0:deadbeefdeadbeef", "--generation", String(attempt.identity.generation)],
    });
    assert.equal(foreign.status, 1, "AC-1038/a the right generation with a FOREIGN token must be refused (exit 1)");
    assert.equal(foreign.report?.verdict, "release-refused", "AC-1038/a foreign-token settlement verdict");

    // Both refusals changed nothing: the claim is still exactly where it was.
    assert.equal(markerOid(w, "settle-exact"), m0, "AC-1038/a a refused settlement must leave the marker oid untouched");
    assert.deepEqual(entryFor(w, "settle-exact"), entry0, "AC-1038/a a refused settlement must leave the canonical entry untouched");
    assert.equal(deletePushCountFor(w, "settle-exact"), 0, "AC-1038/a a refused settlement must attempt NO marker delete");

    // (iii) the exact identity — and only it — settles the claim.
    const settled = settleAttempt(w, "a", "settle-exact", attempt);
    assert.equal(settled.status, 0, `AC-1038/a the attempt's own identity must settle its claim (got: ${settled.report?.reason ?? settled.stderr})`);
    assert.equal(settled.report?.verdict, "released", "AC-1038/a exact-identity settlement verdict");
    assert.match(String(settled.report?.reason), new RegExp(`generation ${attempt.identity.generation}\\b`), "AC-1038/a the settlement must name the generation it released");
    assert.equal(markerOid(w, "settle-exact"), null, "AC-1038/a the settled claim's marker must be gone");
    assert.equal(entryFor(w, "settle-exact"), null, "AC-1038/a the settled claim's canonical entry must be dropped");
    assert.equal(deletePushCountFor(w, "settle-exact"), 1, "AC-1038/a the settlement deletes the marker exactly once");
  });
});

// ── b: crash-recovery IDEMPOTENCY ──────────────────────────────────────────────────────────────

test("AC-1038/b crash recovery is IDEMPOTENT — the same crash event replayed twice takes effect ONCE", () => {
  withWorld("idem", { "settle-crash": ["plugin/scripts/settle-crash.ts"] }, (w) => {
    const attempt = attemptOf(claim(w, "a", "settle-crash"));

    // THE CRASH: the attempt exited without settling. Its claim is still live — that is the state
    // recovery has to recognise, and it is read from the remote, not from the dead process.
    assert.ok(markerOid(w, "settle-crash"), "AC-1038/b a crashed attempt leaves its claim marker live");
    assert.ok(entryFor(w, "settle-crash"), "AC-1038/b a crashed attempt leaves its canonical entry live");

    // Recovery, once.
    const r1 = crashRecovery(w, "a", "settle-crash", attempt);
    assert.equal(r1.status, 0, `AC-1038/b the recovery must settle the crashed attempt's claim (got: ${r1.report?.reason ?? r1.stderr})`);
    assert.equal(r1.report?.verdict, "released", "AC-1038/b recovery verdict");
    assert.equal(markerOid(w, "settle-crash"), null, "AC-1038/b recovery deletes the marker");
    assert.equal(entryFor(w, "settle-crash"), null, "AC-1038/b recovery drops the canonical entry");
    const tip1 = ledgerTip(w);
    const commits1 = ledgerCommits(w);
    const deletes1 = deletePushCountFor(w, "settle-crash");
    assert.equal(deletes1, 1, "AC-1038/b the recovery deleted the marker exactly once");

    // The SAME crash event, redelivered (at-least-once delivery is the normal case). The STATE
    // readings come first: "did the second delivery change anything" is the property; the replay's
    // own exit code/verdict is only the mechanism's report about itself.
    const r2 = crashRecovery(w, "a", "settle-crash", attempt, { replay: true });
    assert.equal(
      markerOid(w, "settle-crash"),
      null,
      "AC-1038/b crash replay applied the terminal effect twice: the second replay must leave the claim settled (no marker resurrected)",
    );
    assert.equal(ledgerTip(w), tip1, "AC-1038/b crash replay applied the terminal effect twice: the canonical ledger tip must not move");
    assert.equal(ledgerCommits(w), commits1, "AC-1038/b crash replay applied the terminal effect twice: no second ledger commit");
    assert.equal(deletePushCountFor(w, "settle-crash"), deletes1, "AC-1038/b crash replay applied the terminal effect twice: no second marker delete");
    assert.equal(r2.status, 0, `AC-1038/b replaying a completed recovery must stay exit 0, not fail (got ${r2.status}: ${r2.stderr})`);
    assert.equal(r2.report?.verdict, "released", "AC-1038/b the replay reports released (idempotent no-op), not an error");
    assert.match(String(r2.report?.reason), /nothing to release/, "AC-1038/b the replay must report that there was nothing left to release");
  });
});

// ── c: OWNER-FENCED recovery ───────────────────────────────────────────────────────────────────

test("AC-1038/c crash recovery is OWNER-FENCED — the crashed attempt cannot settle the generation that replaced it", () => {
  withWorld("fence", { "settle-fence": ["plugin/scripts/settle-fence.ts"] }, (w) => {
    const crashed = attemptOf(claim(w, "a", "settle-fence"));
    const m1 = markerOid(w, "settle-fence");
    assert.ok(m1, "AC-1038/c the first attempt's marker must exist");

    // Machine B takes the claim over (the crashed attempt's lease is stale).
    const taken = reclaim(w, "b", "settle-fence");
    assert.equal(taken.status, 0, `AC-1038/c the reclaim must succeed (got: ${taken.report?.reason ?? taken.stderr})`);
    assert.equal(taken.report?.verdict, "reclaimed", "AC-1038/c reclaim verdict");
    const owner2 = { id: "settle-fence", identity: { owner: taken.report.owner, generation: taken.report.generation } };
    assert.notEqual(owner2.identity.owner, crashed.identity.owner, "AC-1038/c a takeover rotates the owner token");
    assert.ok(owner2.identity.generation > crashed.identity.generation, "AC-1038/c a takeover advances the generation");

    const m2 = markerOid(w, "settle-fence");
    const entry2 = entryFor(w, "settle-fence");
    assert.equal(markerIdentity(w, "settle-fence")?.owner, owner2.identity.owner, "AC-1038/c the marker names the NEW owner");
    assert.equal(markerIdentity(w, "settle-fence")?.generation, owner2.identity.generation, "AC-1038/c the marker carries the NEW generation");

    // The crashed attempt's recovery arrives late. The DAMAGE readings come first — "did the
    // replacement claim survive" is the property; the exit code is the mechanism's own report.
    const late = crashRecovery(w, "a", "settle-fence", crashed);
    assert.deepEqual(
      entryFor(w, "settle-fence"),
      entry2,
      "AC-1038/c the replacement claim must survive a stale recovery: the canonical entry changed",
    );
    assert.equal(markerOid(w, "settle-fence"), m2, "AC-1038/c the replacement claim must survive a stale recovery: the marker oid changed");
    assert.equal(
      late.status,
      1,
      `AC-1038/c a crashed attempt's settlement must be REFUSED once its generation was replaced (owner fence) — got exit ${late.status}, verdict '${late.report?.verdict}'`,
    );
    assert.equal(late.report?.verdict, "release-refused", "AC-1038/c owner-fenced recovery verdict");
    assert.equal(late.report?.staleOwner, true, "AC-1038/c owner-fenced recovery must report staleOwner");

    // The fence is a fence, not a wall: the CURRENT owner's recovery does settle.
    const current = crashRecovery(w, "b", "settle-fence", owner2);
    assert.equal(current.status, 0, `AC-1038/c the current owner's recovery must settle its claim (got: ${current.report?.reason ?? current.stderr})`);
    assert.equal(current.report?.verdict, "released", "AC-1038/c current-owner recovery verdict");
    assert.equal(markerOid(w, "settle-fence"), null, "AC-1038/c current-owner recovery removes the marker");
    assert.equal(entryFor(w, "settle-fence"), null, "AC-1038/c current-owner recovery drops the canonical entry");
  });
});

// ── d: DELAYED / DUPLICATE events ─────────────────────────────────────────────────────────────

test("AC-1038/d delayed/duplicate terminal events are SAFE — a late settlement cannot take a newer claim", () => {
  withWorld("late", { "settle-late": ["plugin/scripts/settle-late.ts"] }, (w) => {
    // Attempt 1 settles normally (the fast path), then a fresh attempt claims the task again.
    const first = attemptOf(claim(w, "a", "settle-late"));
    const settled = settleAttempt(w, "a", "settle-late", first);
    assert.equal(settled.status, 0, `AC-1038/d the first settlement must succeed (got: ${settled.report?.reason ?? settled.stderr})`);
    const second = attemptOf(claim(w, "b", "settle-late"));

    // THE READING THE GENERATION ALONE CANNOT GIVE: after a completed release the cycle counter
    // restarts, so the fresh claim is generation 1 AGAIN — and only the token tells them apart.
    assert.equal(second.identity.generation, 1, "AC-1038/d a fresh admission after a release restarts the generation counter at 1");
    assert.notEqual(second.identity.owner, first.identity.owner, "AC-1038/d the fresh admission carries a different owner token");

    const mB = markerOid(w, "settle-late");
    const entryB = entryFor(w, "settle-late");
    assert.ok(mB && entryB, "AC-1038/d the fresh claim must be live before the delayed event arrives");

    // The DELAYED duplicate of attempt 1's terminal event arrives now (same generation number!).
    // Damage readings first, then the mechanism's own report.
    const late = settleAttempt(w, "a", "settle-late", first);
    assert.deepEqual(
      entryFor(w, "settle-late"),
      entryB,
      "AC-1038/d a delayed settlement must not touch the newer claim: the canonical entry changed",
    );
    assert.equal(markerOid(w, "settle-late"), mB, "AC-1038/d a delayed settlement must not touch the newer claim: the marker oid changed");
    assert.equal(
      late.status,
      1,
      "AC-1038/d a delayed settlement carrying a superseded identity must be REFUSED even when its generation number matches",
    );
    assert.equal(late.report?.verdict, "release-refused", "AC-1038/d delayed-settlement verdict");
    assert.equal(identityMatches(entryFor(w, "settle-late"), second.identity), true, "AC-1038/d the live entry still belongs to the newer attempt");

    // A delayed settlement for a task NOBODY holds is a harmless no-op that writes NOTHING.
    const tipBefore = ledgerTip(w);
    const idle = settleAttempt(w, "a", "settle-late-idle", { id: "settle-late-idle", identity: { owner: "host:0:cafebabecafebabe", generation: 3 } });
    assert.equal(idle.status, 0, `AC-1038/d a settlement for an unclaimed task is a no-op, exit 0 (got ${idle.status}: ${idle.stderr})`);
    assert.match(String(idle.report?.reason), /nothing to release/, "AC-1038/d the no-op must say there was nothing to release");
    assert.equal(ledgerTip(w), tipBefore, "AC-1038/d an idle delayed settlement must not write the canonical ledger");
    assert.equal(markerOid(w, "settle-late-idle"), null, "AC-1038/d an idle delayed settlement must not create a marker");
  });
});

// ── e: cannot remove a NEWER generation ────────────────────────────────────────────────────────

test("AC-1038/e a settlement CANNOT REMOVE a newer generation — zero delete pushes, marker and ledger unchanged", () => {
  withWorld("nogen", { "settle-remove": ["plugin/scripts/settle-remove.ts"] }, (w) => {
    const crashed = attemptOf(claim(w, "a", "settle-remove"));
    const taken = reclaim(w, "b", "settle-remove");
    assert.equal(taken.status, 0, `AC-1038/e the reclaim must succeed (got: ${taken.report?.reason ?? taken.stderr})`);
    const m2 = markerOid(w, "settle-remove");
    const entry2 = entryFor(w, "settle-remove");
    assert.ok(m2, "AC-1038/e the newer generation must have a marker");
    assert.ok(entry2, "AC-1038/e the newer generation must have a canonical entry");

    const deletesBefore = deletePushCountFor(w, "settle-remove");
    const tipBefore = ledgerTip(w);

    // The stale attempt's settlement runs against the NEWER generation. THE FOUR READINGS that say
    // "cannot remove" come first: the destructive step was never even ATTEMPTED and nothing moved.
    const late = settleAttempt(w, "a", "settle-remove", crashed);
    assert.equal(
      markerOid(w, "settle-remove"),
      m2,
      "AC-1038/e a late settlement removed a newer generation: the replacement marker oid changed",
    );
    assert.deepEqual(entryFor(w, "settle-remove"), entry2, "AC-1038/e a late settlement removed a newer generation: the canonical entry changed");
    assert.equal(deletePushCountFor(w, "settle-remove"), deletesBefore, "AC-1038/e a refused settlement must attempt ZERO marker deletes");
    assert.equal(ledgerTip(w), tipBefore, "AC-1038/e a refused settlement must not write the canonical ledger");
    assert.equal(late.status, 1, "AC-1038/e a stale settlement must be refused (exit 1) rather than remove a newer generation");

    // POSITIVE CONTROL — the oid reading above is not vacuous. The PRE-FIX act (an UNQUALIFIED
    // marker delete, `git push --delete refs/heads/task/<id>`) reaches the same marker and removes
    // it, so "marker oid unchanged" is a measurement that CAN take the other value.
    const control = spawnSync("git", ["-C", w.a, "push", "-q", "--delete", w.shared, markerRef("settle-remove")], {
      encoding: "utf8",
      env: machineEnv(w, "a"),
    });
    assert.equal(control.status, 0, `AC-1038/e positive control: the unqualified delete must be applied (${control.stderr})`);
    assert.equal(
      markerOid(w, "settle-remove"),
      null,
      "AC-1038/e positive control: an UNQUALIFIED delete DOES remove the newer marker ⇒ the oid reading is sensitive",
    );
    assert.equal(deletePushCountFor(w, "settle-remove"), deletesBefore + 1, "AC-1038/e positive control: the audit counts that delete");
  });
});

// ── f: INVENTORY — what this carrier does NOT prove ───────────────────────────────────────────

test("AC-1038/f INVENTORY the Worker Driver terminal-outcome path does not call the release primitive (zero, with a positive control)", () => {
  // A settlement CALL, in code position. ⛔ `codeOnlyText` is a JS/TS comment masker: on a .sh file
  // its string state desyncs on an apostrophe inside a `#` header comment and blanks later CODE
  // lines (measured on release-task.sh), so this arm masks only the .ts driver and reads the
  // positive control off a specific line known to be code.
  const SETTLEMENT_RE = /(?<![\w-])(release-task\.sh|claim-task\.sh|--release(?![-\w])|settleClaim|settle-claim)/;

  const driverCode = codeOnlyText(readFileSync(workerDriverTs, "utf8"));
  const hits = driverCode
    .split("\n")
    .map((line, i) => ({ line: i + 1, text: line }))
    .filter((h) => SETTLEMENT_RE.test(h.text));
  assert.deepEqual(
    hits,
    [],
    `AC-1038/f the Worker Driver terminal-outcome path is NOT wired to the release primitive — this carrier must not be read as proving it is (found ${hits.length}: ${JSON.stringify(hits.slice(0, 3))})`,
  );

  // POSITIVE CONTROL: the same predicate fires on the primitive's real call site (`release_args=
  // (--release …)` inside claim-task.sh). A zero without this would be an empty loop, not a reading.
  const controlLines = readFileSync(claimTaskShPath, "utf8")
    .split("\n")
    .filter((l) => l.trim().startsWith("local release_args=(--release"));
  assert.equal(controlLines.length, 1, "AC-1038/f positive control: the primitive's call site must be findable (exactly one line)");
  assert.equal(SETTLEMENT_RE.test(controlLines[0]), true, "AC-1038/f positive control: the predicate must fire on the real call site");
});

// ── AC3: isolation — every remote this run touched was the test-created bare repo ──────────────

test("AC-1038/g ISOLATION every ls-remote/fetch/push targeted THIS run's mkdtemp bare remote (guard violations: 0)", (t) => {
  assert.ok(guard.worlds.length >= 5, `AC-1038/g the arms above must have built their own worlds (got ${guard.worlds.length})`);
  const violations = guard.worlds.flatMap((w) => w.violations);
  assert.deepEqual(violations, [], `AC-1038/g a git operation targeted a remote outside the test-created bare repo: ${JSON.stringify(violations.slice(0, 3))}`);
  for (const w of guard.worlds) {
    assert.ok(w.root.startsWith(TMP_REAL), `AC-1038/g every world root must be under os.tmpdir() (got '${w.root}')`);
    assert.equal(w.bare, "true", `AC-1038/g the remote must be a bare repo (got '${w.bare}')`);
    assert.ok(w.shared.startsWith(w.root), `AC-1038/g the shared remote must live inside its world (got '${w.shared}')`);
    // The reading AC3 asks for, on the machine clone that does the claiming.
    assert.equal(w.originUrlA, w.shared, `AC-1038/g machine A's remote.origin.url must be the world's bare repo (got '${w.originUrlA}')`);
    assert.equal(w.originUrlB, w.shared, `AC-1038/g machine B's remote.origin.url must be the world's bare repo (got '${w.originUrlB}')`);
  }
  // The guard is not a no-op: these runs made real remote calls (nothing was skipped into a green).
  const guarded = guard.worlds.reduce((n, w) => n + w.gitInvocations, 0);
  assert.ok(guarded >= 10, `AC-1038/g the runs must have made real remote calls for the guard to be reading (got ${guarded} audited git invocations)`);
  assert.ok(guard.runs.length >= 15, `AC-1038/g the arms must have driven the real entry points (got ${guard.runs.length} runs)`);

  // The AC3 reading, emitted as a diagnostic so it is reproducible from the run itself (the worlds
  // are removed afterwards, so this print is the only durable form of the origin-url reading).
  t.diagnostic(
    `AC-1038/g worlds=${guard.worlds.length} violations=0 audited_git_invocations=${guarded} entry_point_runs=${guard.runs.length}`,
  );
  for (const w of guard.worlds) {
    t.diagnostic(`AC-1038/g remote.origin.url A=${w.originUrlA} B=${w.originUrlB} bare=${w.bare} root=$(mkdtemp)`);
  }
});

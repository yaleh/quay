// @test-group engine
// gap-cross-project-dogfood-quay-self-usage-c2-up7h5g — the marker publication must keep
// `classifyPushResult`'s FOUR states apart.
//
// The defect: `publishMarker` folded its classifier's result into three states
// (`outcome === "definite-failure" ? "definite-failure" : "rejected"`), so `contended` (the remote
// REFUSED the ref update — a decided verdict) and `ambiguous` (the exchange broke after the request
// may have applied — NOT a verdict) became the same value. `--admit` then printed
//     already-claimed: task/<id> … (another machine claimed the marker first)
// and exited 1 for BOTH. claim-task.sh's own exit-code contract says exit 1 is "a refusal … a
// DECIDED verdict about an observed canonical state", so an unreachable-but-maybe-applied host
// reported a peer's claim for a task NOBODY had claimed, and the dispatch step skipped it.
//
// These tests drive the REAL `claim-task.sh --admit` against a REAL bare-repo world (two machines),
// with ONE seam: a `git` shim on the claim process's PATH that delegates to the real git binary and
// fails ONLY the `task/<id>` marker push. Everything else (ledger read, ledger CAS, marker reads)
// is real git against a real remote, and the shim's failure texts are the VERBATIM stderr a real
// host produces (the ambiguous arm is the measured output of
// `GIT_SSH_COMMAND='ssh -o ConnectTimeout=2' git push ssh://10.255.255.1/x` — a connect timeout,
// captured 2027-01-02: "ssh: connect to host …: Connection timed out" + "fatal: Could not read from
// remote repository."; note the second line alone is a DEFINITE_FAILURE phrase, which is why
// ambiguity must be tested first, and why the fold was reachable on a host with no usable network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { readMarkerOutcome } from "../scripts/claim-task.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const claimTask = join(repoRoot, "plugin", "scripts", "claim-task.sh");

// The REAL git binary, resolved BEFORE any PATH manipulation, so the shim can delegate to it.
const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

// Isolated HOME per machine clone (one shared global git config turns two "machines" into one host).
const gitHome = new Map();

function homeEnv(machineRoot) {
  const home = gitHome.get(machineRoot);
  if (!home) return null;
  return {
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
    GIT_CONFIG_SYSTEM: "/dev/null",
    XDG_CONFIG_HOME: join(home, ".config"),
  };
}

function git(cwd, ...args) {
  const env = homeEnv(cwd);
  const res = spawnSync(realGit, ["-C", cwd, ...args], {
    encoding: "utf8",
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function makeTmp(prefix) {
  return mkdtempSync(join(tmpdir(), `claim-marker-${prefix}-`));
}

function cleanup(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

// A `git` shim: delegate everything to the real binary EXCEPT a push whose refspec publishes a
// `task/<id>` marker. FAKE_GIT_MARKER_MODE picks which failure the remote "produces".
function writeGitShim(dir) {
  mkdirSync(dir, { recursive: true });
  const shim = join(dir, "git");
  writeFileSync(
    shim,
    `#!/usr/bin/env bash
# Test seam: the ONLY intercepted operation is the marker publication (push of refs/heads/task/*).
has_push=0
marker_refspec=0
for a in "$@"; do
  [ "$a" = "push" ] && has_push=1
  case "$a" in *:refs/heads/task/*) marker_refspec=1 ;; esac
done
if [ "$has_push" = "1" ] && [ "$marker_refspec" = "1" ]; then
  case "\${FAKE_GIT_MARKER_MODE:-ambiguous}" in
    ambiguous)
      # Verbatim stderr of a real connect timeout (see this file's header).
      printf '%s\\n' "ssh: connect to host 10.255.255.1 port 22: Connection timed out" "fatal: Could not read from remote repository." >&2
      ;;
    contended)
      # Verbatim shape of a git refusal of the ref update (lease/non-fast-forward).
      printf '%s\\n' " ! [rejected]        deadbeef -> task/alpha (stale info)" "error: failed to push some refs to 'x'" >&2
      ;;
    definite)
      # Verbatim stderr of a host whose remote name does not resolve (nothing was attempted there).
      printf '%s\\n' "fatal: unable to access 'http://no-such-host.invalid/x.git/': Could not resolve host: no-such-host.invalid" >&2
      ;;
  esac
  exit 128
fi
exec ${JSON.stringify(realGit)} "$@"
`,
    { mode: 0o755 },
  );
  return shim;
}

function runClaim(root, args, env) {
  const res = spawnSync("bash", [claimTask, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...(homeEnv(root) ?? {}), ...(env ?? {}) },
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function writeTask(dir, id, touchesLines) {
  mkdirSync(join(dir, "tasks"), { recursive: true });
  const body = `---\nid: ${id}\nstatus: ready\n---\n\n## Touches\n\n${touchesLines.map((t) => `- ${t}`).join("\n")}\n`;
  writeFileSync(join(dir, "tasks", `${id}.md`), body, "utf8");
}

// Shared bare repo + machine A cloning it, with one seeded task.
function makeWorld(prefix, tasks) {
  const root = makeTmp(prefix);
  const shared = join(root, "shared.git");
  const a = join(root, "a");
  const homeA = join(root, "home-a");
  mkdirSync(homeA, { recursive: true });
  writeFileSync(join(homeA, ".gitconfig"), "[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n", "utf8");
  gitHome.set(root, homeA);
  gitHome.set(a, homeA);
  assert.equal(git(root, "init", "-q", "--bare", shared).status, 0);
  assert.equal(git(root, "clone", "-q", shared, a).status, 0);
  git(a, "config", "user.name", "machine-a");
  git(a, "config", "user.email", "a@example.com");
  for (const [id, touches] of Object.entries(tasks)) writeTask(a, id, touches);
  assert.equal(git(a, "add", "-A").status, 0);
  assert.equal(git(a, "commit", "-q", "-m", "seed tasks").status, 0, "seed commit must succeed");
  assert.equal(git(a, "push", "-q", "origin", "HEAD:master").status, 0, "seed push must succeed");
  return { root, shared, a };
}

/** The `task/*` markers that exist ON THE SHARED REMOTE — the only cross-host claim signal. */
function markerRefs(shared) {
  const r = git(shared, "for-each-ref", "--format=%(refname)", "refs/heads/task/*");
  assert.equal(r.status, 0, "for-each-ref on the bare repo must succeed");
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
}

// ── the defect ─────────────────────────────────────────────────────────────────────────────────────

test("an AMBIGUOUS marker push is NOT reported as another machine's claim (exit 2, no marker ref)", () => {
  const w = makeWorld("ambiguous", { alpha: ["plugin/scripts/claim-task.ts"] });
  try {
    const shim = writeGitShim(join(w.root, "shim"));
    const r = runClaim(w.a, ["alpha", "--root", w.a, "--remote", w.shared], {
      PATH: `${dirname(shim)}:${process.env.PATH}`,
      FAKE_GIT_MARKER_MODE: "ambiguous",
    });

    // The premise of the defect: NOBODY claimed this task — there is no marker on the shared repo.
    assert.deepEqual(markerRefs(w.shared), [], "the marker push never landed (nobody claimed the task)");

    // ...so no output may name another machine's claim.
    assert.doesNotMatch(
      r.stdout,
      /another machine claimed the marker first/,
      `an ambiguous push must not be reported as a peer's claim; stdout was: ${JSON.stringify(r.stdout)}`,
    );
    assert.doesNotMatch(r.stdout, /^already-claimed:/m, `stdout was: ${JSON.stringify(r.stdout)}`);
    // "Could not evaluate" is exit 2 in claim-task.sh's contract, and its cause goes to stderr.
    assert.equal(r.status, 2, `expected could-not-evaluate (2), got ${r.status}; stdout=${JSON.stringify(r.stdout)} stderr=${JSON.stringify(r.stderr)}`);
    assert.match(r.stderr, /remote-failure:/, `stderr must carry the cause: ${JSON.stringify(r.stderr)}`);
    assert.match(r.stderr, /marker/, `stderr must name the unverified marker publication: ${JSON.stringify(r.stderr)}`);
  } finally {
    cleanup(w.root);
  }
});

test("the JSON report distinguishes an ambiguous marker publication from a refusal", () => {
  const w = makeWorld("ambiguous-json", { alpha: ["plugin/scripts/claim-task.ts"] });
  try {
    const shim = writeGitShim(join(w.root, "shim"));
    const r = runClaim(w.a, ["alpha", "--root", w.a, "--remote", w.shared, "--json"], {
      PATH: `${dirname(shim)}:${process.env.PATH}`,
      FAKE_GIT_MARKER_MODE: "ambiguous",
    });
    const line = r.stdout.split("\n").find((l) => l.trim().startsWith("{"));
    assert.ok(line, `the report must be one JSON line; stdout was: ${JSON.stringify(r.stdout)}`);
    const report = JSON.parse(line);
    assert.equal(report.admitted, true, "the ledger CAS did land — the entry is admitted");
    assert.equal(report.marker, "ambiguous", `the report must name the publication state, got ${JSON.stringify(report.marker)}`);
    assert.equal(r.status, 2, "admitted-but-unverified is not an admission verdict");
  } finally {
    cleanup(w.root);
  }
});

// ── negative controls: the decided verdicts must keep their own behaviour ──────────────────────────

test("NEGATIVE CONTROL: a CONTENDED marker push is still a refusal (exit 1, already-claimed)", () => {
  const w = makeWorld("contended", { alpha: ["plugin/scripts/claim-task.ts"] });
  try {
    const shim = writeGitShim(join(w.root, "shim"));
    const r = runClaim(w.a, ["alpha", "--root", w.a, "--remote", w.shared], {
      PATH: `${dirname(shim)}:${process.env.PATH}`,
      FAKE_GIT_MARKER_MODE: "contended",
    });
    assert.equal(r.status, 1, `a refused marker update is a decided verdict (1); stdout=${JSON.stringify(r.stdout)}`);
    assert.match(r.stdout, /already-claimed: task\/alpha/);
    assert.match(r.stdout, /another machine claimed the marker first/);
    assert.equal(r.stderr.trim(), "", `a refusal is not a transport failure; stderr=${JSON.stringify(r.stderr)}`);
  } finally {
    cleanup(w.root);
  }
});

test("NEGATIVE CONTROL: a DEFINITE marker failure is exit 2 and never already-claimed", () => {
  const w = makeWorld("definite", { alpha: ["plugin/scripts/claim-task.ts"] });
  try {
    const shim = writeGitShim(join(w.root, "shim"));
    const r = runClaim(w.a, ["alpha", "--root", w.a, "--remote", w.shared], {
      PATH: `${dirname(shim)}:${process.env.PATH}`,
      FAKE_GIT_MARKER_MODE: "definite",
    });
    assert.equal(r.status, 2, `definite-failure is could-not-evaluate (2); stdout=${JSON.stringify(r.stdout)}`);
    assert.doesNotMatch(r.stdout, /another machine claimed the marker first/);
    assert.match(r.stderr, /remote-failure:/);
    assert.match(r.stderr, /marker publication could not reach/);
  } finally {
    cleanup(w.root);
  }
});

// ── the pure reading the adapter now goes through ──────────────────────────────────────────────────

test("readMarkerOutcome: only a refused update is a refusal; unexplainable values fail closed", () => {
  assert.deepEqual(readMarkerOutcome("pushed"), { published: true, refused: false, couldNotEvaluate: false });
  assert.deepEqual(readMarkerOutcome("contended"), { published: false, refused: true, couldNotEvaluate: false });
  assert.deepEqual(readMarkerOutcome("definite-failure"), { published: false, refused: false, couldNotEvaluate: true });
  assert.deepEqual(readMarkerOutcome("ambiguous"), { published: false, refused: false, couldNotEvaluate: true });
  assert.deepEqual(readMarkerOutcome("skipped"), { published: false, refused: false, couldNotEvaluate: false });
  // "skipped" is only legitimate when nothing was admitted: an ADMITTED candidate with no marker
  // attempt is could-not-evaluate, never a refusal.
  assert.deepEqual(readMarkerOutcome("skipped", { admitted: true }), { published: false, refused: false, couldNotEvaluate: true });
  // A value this reader does not understand is NOT a refusal (hard rule 3b).
  assert.deepEqual(readMarkerOutcome("rejected"), { published: false, refused: false, couldNotEvaluate: true });
});

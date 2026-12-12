// @test-group engine
// release-branch-janitor.test.mjs — tests for the SELF-ACTING carrier of the release protocol's
// last step (tasks/gap-ac271-finish-step-needs-self-acting-carrier).
//
// THE DEFECT THIS CARRIER CLOSES: AC-271 accepts two compliant terminal forms for a release branch —
// (a) it does not exist, or (b) `git tag --points-at <branch>` is non-empty. SPEC §12.2 (human
// ruling 2026-09-20) puts the version tag on the MERGE POINT back into develop, a CHILD of the
// branch tip ⇒ for any release cut performed by the SPEC's own procedure, form (b) is STRUCTURALLY
// UNREACHABLE and DELETE is the only reachable compliant form. That step was performed only by
// whoever remembered it — measured three times (release/v0.10.0, release/ac4-reading, release/v0.11.0
// all vanished with zero trace), the third time by the repo's own release cut.
//
// These tests hold the carrier's load-bearing properties at once, so a regression in any of them
// turns RED:
//   (a) it runs the SAME enumeration AC-271 runs, and dispatches each branch to exactly ONE of three
//       mutually-distinguishable outcomes (compliant ⇒ untouched; red+licensed ⇒ ended THROUGH
//       release-branch-finish.sh; red+unlicensed ⇒ LEFT IN PLACE);
//   (b) the "left in place" half is not a courtesy — the criterion must still be able to take FALSE
//       on that branch (hard rule 4: a janitor that "cleaned" it would make the judgment vacuous);
//   (c) an instrument failure ("could not look") never shares its output with "there were none"
//       (hard rule 3b) — asserted against a real fake-PATH shim with NO git on it;
//   (d) the record distinguishes "ran, nothing to handle" from "never ran" / "could not be read",
//       each with its OWN exit code and CAUSE= (hard rules 3b/9);
//   (e) the record's vocabulary does not re-use the neighbouring carriers' `form=` (finish) or
//       `shape=` (sandbox) words — checked mechanically against the script's own declaration, and
//       the CHECK ITSELF is exercised against a deliberately-collapsed vocabulary so it can take
//       false (hard rule 4: an assertion that cannot fail is not an assertion).
//
// ⛔ The tests never touch the real checkout: every fixture is a self-contained temp git repo, and the
// janitor's carrier is a COPY of the real release-branch-finish.sh running with `--root <fixture>`.
//
// Run:
//   scripts/test.sh plugin/test/release-branch-janitor.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const SCRIPT = join(repoRoot, "plugin", "scripts", "release-branch-janitor.ts");
const CARRIER_SRC = join(repoRoot, "plugin", "scripts", "release-branch-finish.sh");

function git(cwd, ...args) {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function run(args, opts = {}) {
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args], {
    encoding: "utf8",
    ...opts,
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function runJson(args, opts = {}) {
  const r = run([...args, "--json"], opts);
  let payload = null;
  try {
    payload = JSON.parse(r.stdout);
  } catch {
    payload = null;
  }
  return { ...r, payload };
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
}

/** The enumerated release branches — the SAME read AC-271's criterion makes. */
function releaseBranches(root) {
  const r = git(root, "for-each-ref", "--format=%(refname:short)", "refs/heads/release-*", "refs/heads/release/*");
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean).sort();
}

function tagsPointingAt(root, branch) {
  return git(root, "tag", "--points-at", `refs/heads/${branch}`).stdout.split("\n").filter(Boolean);
}

function branchExists(root, branch) {
  return git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`).status === 0;
}

function readTrace(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
}

/**
 * A temp repo carrying a COPY of the REAL `release-branch-finish.sh` at the path the janitor looks
 * for it, so the deletion really goes through the carrier (⛔ never a re-implementation).
 */
function makeRepo(prefix) {
  const root = mkdtempSync(join(tmpdir(), `release-branch-janitor-${prefix}-`));
  assert.equal(git(root, "init", "-q", "-b", "develop").status, 0);
  git(root, "config", "user.name", "test");
  git(root, "config", "user.email", "test@example.com");
  mkdirSync(join(root, "plugin", "scripts"), { recursive: true });
  copyFileSync(CARRIER_SRC, join(root, "plugin", "scripts", "release-branch-finish.sh"));
  writeFileSync(join(root, ".gitignore"), ".quay/\n", "utf8");
  writeFileSync(join(root, "seed.txt"), "seed\n", "utf8");
  assert.equal(git(root, "add", "-A").status, 0);
  assert.equal(git(root, "commit", "-q", "-m", "seed").status, 0);
  return root;
}

function tempTrace(prefix) {
  const dir = mkdtempSync(join(tmpdir(), `release-branch-janitor-trace-${prefix}-`));
  return { dir, file: join(dir, "janitor.jsonl") };
}

/**
 * Build the EXACT shape SPEC §12.2 produces: a release branch whose tip is NOT on a tag, with the
 * version tag on a DESCENDANT merge point that `develop` does NOT contain — so `tag --contains`
 * licenses the delete while `develop..<branch>` does not (the tag licence is isolated on purpose).
 * Returns the branch tip sha.
 */
function makeRedTaggedBranch(root, branch, tag) {
  const seed = git(root, "rev-parse", "HEAD").stdout.trim();
  git(root, "checkout", "-q", "-b", branch, seed);
  git(root, "commit", "-q", "--allow-empty", "-m", `${branch}: release work`);
  const tip = git(root, "rev-parse", "HEAD").stdout.trim();
  // The merge point lives on its OWN branch (not develop), so develop does not hold the tip.
  git(root, "checkout", "-q", "-b", `mergepoint-${tag}`, "develop");
  git(root, "merge", "-q", "--no-ff", "-m", `merge point for ${tag} (SPEC 12.2)`, branch);
  git(root, "tag", tag, "HEAD");
  git(root, "checkout", "-q", "develop");
  assert.deepEqual(tagsPointingAt(root, branch), [], "fixture must be form-(b)-unreachable");
  assert.equal(git(root, "tag", "--contains", branch).stdout.trim(), tag);
  assert.notEqual(git(root, "rev-list", "--count", `develop..${branch}`).stdout.trim(), "0");
  return tip;
}

// ── AC3: the three dispositions, in ONE pass, each with its own exit code ────────────────────────

test("AC3: one pass dispatches compliant / licensed-red / unlicensed-red to three distinct outcomes", () => {
  const root = makeRepo("three");
  const t = tempTrace("three");
  try {
    const seed = git(root, "rev-parse", "HEAD").stdout.trim();

    // (i) COMPLIANT: tip sits verbatim on a tag (`tag --points-at` non-empty).
    git(root, "branch", "release/parked", seed);
    git(root, "tag", "v-parked", "release/parked");

    // (ii) RED + LICENSED: exactly SPEC §12.2's shape — the tag is on the merge point, the branch
    // tip is its parent ⇒ `--points-at` is empty but `tag --contains` is not.
    const taggedTip = makeRedTaggedBranch(root, "release/tagged", "v-tagged");

    // (iii) RED + UNLICENSED: a commit that is in no tag and not merged into develop.
    git(root, "checkout", "-q", "-b", "release/nolicense", seed);
    git(root, "commit", "-q", "--allow-empty", "-m", "unreleased work");
    git(root, "checkout", "-q", "develop");

    assert.deepEqual(releaseBranches(root), ["release/nolicense", "release/parked", "release/tagged"]);

    const r = runJson(["--root", root, "--trace", t.file]);
    assert.equal(r.status, 3, `left-alone must win the run verdict here:\n${r.stdout}\n${r.stderr}`);

    const byBranch = new Map((r.payload?.decisions ?? []).map((d) => [d.branch, d]));
    assert.equal(byBranch.get("release/parked")?.disposition, "parked-compliant");
    assert.equal(byBranch.get("release/parked")?.exit, 0);
    assert.equal(byBranch.get("release/parked")?.license, "tag:v-parked");
    assert.equal(byBranch.get("release/tagged")?.disposition, "finished-via-carrier");
    assert.equal(byBranch.get("release/tagged")?.exit, 10);
    assert.equal(byBranch.get("release/tagged")?.license, "tag:v-tagged");
    assert.equal(byBranch.get("release/nolicense")?.disposition, "left-alone-no-license");
    assert.equal(byBranch.get("release/nolicense")?.exit, 13);
    assert.equal(byBranch.get("release/nolicense")?.license, "no-license");

    // (i) untouched — still there, still parked on its tag.
    assert.equal(branchExists(root, "release/parked"), true);
    assert.deepEqual(tagsPointingAt(root, "release/parked"), ["v-parked"]);
    // (ii) ended — and via the CARRIER, whose own trace carries the matching line.
    assert.equal(branchExists(root, "release/tagged"), false);
    const carrierTrace = readTrace(join(root, ".quay", "release-branch-finish.jsonl"));
    const carrierLine = carrierTrace.find((l) => l.branch === "release/tagged");
    assert.ok(carrierLine, "the finish must go through release-branch-finish.sh, which records it");
    assert.equal(carrierLine.result, "deleted-local");
    assert.equal(carrierLine.form, "tagged");
    assert.equal(carrierLine.sha, taggedTip);
    // (iii) left in place — the branch is STILL THERE and the run says so on stderr.
    assert.equal(branchExists(root, "release/nolicense"), true);
    assert.match(r.stderr, /CAUSE=release-branch-janitor-left-alone-no-license/);
    assert.match(r.stderr, /release\/nolicense/);

    // the janitor's own record: one line per branch decision + exactly one pass summary.
    const jan = readTrace(t.file);
    const branchLines = jan.filter((l) => l.scope === "branch");
    const passLines = jan.filter((l) => l.scope === "pass");
    assert.equal(branchLines.length, 3);
    assert.equal(passLines.length, 1);
    assert.equal(passLines[0].disposition, "pass-left-alone-no-license");
    assert.equal(passLines[0].exit, 3);
    const janTagged = branchLines.find((l) => l.branch === "release/tagged");
    assert.equal(janTagged.disposition, "finished-via-carrier");
    assert.equal(janTagged.license, "tag:v-tagged");
    assert.equal(janTagged.carrier_exit, 0, "the carrier's own exit code must be recorded");
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

test("AC3/S6: a branch fully merged back is licensed by the BASE, not by a tag", () => {
  const root = makeRepo("merged");
  const t = tempTrace("merged");
  try {
    const seed = git(root, "rev-parse", "HEAD").stdout.trim();
    git(root, "checkout", "-q", "-b", "release/mergedonly", seed);
    git(root, "commit", "-q", "--allow-empty", "-m", "release work");
    const tip = git(root, "rev-parse", "HEAD").stdout.trim();
    git(root, "checkout", "-q", "develop");
    // Merged back into develop; NO tag anywhere.
    git(root, "merge", "-q", "--no-ff", "-m", "merge release", "release/mergedonly");
    assert.deepEqual(tagsPointingAt(root, "release/mergedonly"), []);
    assert.equal(git(root, "tag", "--contains", "release/mergedonly").stdout.trim(), "");
    assert.equal(git(root, "rev-list", "--count", `develop..release/mergedonly`).stdout.trim(), "0");

    const r = runJson(["--root", root, "--trace", t.file]);
    assert.equal(r.status, 0, `a merged branch is licensed:\n${r.stdout}\n${r.stderr}`);
    assert.equal(r.payload?.verdict, "finished");
    assert.equal(r.payload?.decisions?.[0]?.license, "merged-into:develop");
    assert.equal(branchExists(root, "release/mergedonly"), false);
    const carrierLine = readTrace(join(root, ".quay", "release-branch-finish.jsonl")).find(
      (l) => l.branch === "release/mergedonly",
    );
    assert.ok(carrierLine, "the merged path must go through the carrier too");
    assert.equal(carrierLine.form, "merged");
    assert.equal(carrierLine.sha, tip);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

// ── AC3 (instrument failure): "could not look" never reads as "there were none" ──────────────────

test("AC3: an instrument failure has its OWN exit code + CAUSE, never 'enumeration empty'", () => {
  const root = makeRepo("instr");
  try {
    // (a) the real thing: an empty namespace ⇒ exit 0 and the "nothing to handle" output.
    const t = tempTrace("instr-empty");
    const clean = run(["--root", root, "--trace", t.file]);
    assert.equal(clean.status, 0);
    assert.match(clean.stdout, /nothing to handle \(enumeration empty\)/);
    cleanup(t.dir);

    // (b) a PATH shim with NO git on it ⇒ the enumeration cannot be PERFORMED.
    const shimDir = mkdtempSync(join(tmpdir(), "release-branch-janitor-shim-"));
    writeFileSync(join(shimDir, "git"), "#!/bin/sh\nexit 127\n", "utf8");
    chmodSync(join(shimDir, "git"), 0o755);
    const t2 = tempTrace("instr-fail");
    try {
      const broken = run(["--root", root, "--trace", t2.file], {
        env: { ...process.env, PATH: shimDir },
      });
      assert.equal(broken.status, 2, "an unperformable enumeration is its own exit code");
      assert.match(broken.stderr, /CAUSE=release-branch-janitor-enumeration-failed/);
      // ⛔ the two outputs must not be the same shape (hard rule 3b).
      assert.doesNotMatch(broken.stdout, /nothing to handle/);
      assert.notEqual(broken.status, clean.status);
      assert.equal(existsSync(t2.file), false, "an instrument failure records no pass line");
    } finally {
      cleanup(shimDir);
      cleanup(t2.dir);
    }
  } finally {
    cleanup(root);
  }
});

// ── AC5: the record's three states, each with its own exit code + CAUSE ──────────────────────────

test("AC5: ran-and-empty / never-ran / unreadable are three distinct outputs", (t) => {
  const root = makeRepo("trace");
  const tr = tempTrace("trace");
  try {
    // (1) never ran: the file does not exist.
    const missing = run(["--log", "--trace", tr.file]);
    assert.equal(missing.status, 4);
    assert.match(missing.stderr, /CAUSE=release-branch-janitor-trace-missing/);

    // (2) ran, nothing to handle: a pass line exists, and `--log` reads it back.
    const pass = run(["--root", root, "--trace", tr.file]);
    assert.equal(pass.status, 0);
    const logged = run(["--log", "--trace", tr.file]);
    assert.equal(logged.status, 0, "a recorded pass must be readable");
    assert.match(logged.stdout, /disposition=pass-clean/);
    assert.match(logged.stdout, /trace: 1 record\(s\)/);
    assert.notEqual(logged.status, missing.status);

    // (3) exists but cannot be read: "could not look" is not "nothing there".
    chmodSync(tr.file, 0o000);
    try {
      // ⛔ The precondition is PROBED, never assumed. `chmod 000` denies read only to a process
      // WITHOUT CAP_DAC_OVERRIDE, and the CI runner runs the suite as uid 0 — its own prerequisite
      // step prints `uid=0` (measured 2026-09-26, run 36205553373). There the file stayed readable,
      // the janitor legitimately reported state (2) (exit 0), and this assertion went `actual 0 !==
      // expected 5` — the test was reporting the HOST, not the mechanism. A host that cannot deny
      // itself read cannot construct state (3) at all, so the sub-case says so instead of failing;
      // states (1) and (2) are asserted unconditionally above, so the three-way distinction is still
      // pinned everywhere it is constructible.
      let deniable = false;
      try {
        accessSync(tr.file, constants.R_OK);
      } catch {
        deniable = true;
      }
      if (!deniable) {
        t.skip(
          `this host cannot deny itself read of ${tr.file} (uid ${process.getuid?.() ?? "?"} ⇒ ` +
            'CAP_DAC_OVERRIDE), so the "exists but cannot be read" state is not constructible here',
        );
        return;
      }
      const unreadable = run(["--log", "--trace", tr.file]);
      assert.equal(unreadable.status, 5);
      assert.match(unreadable.stderr, /CAUSE=release-branch-janitor-trace-unreadable/);
      assert.notEqual(unreadable.status, logged.status);
      assert.notEqual(unreadable.status, missing.status);
    } finally {
      chmodSync(tr.file, 0o600);
    }
  } finally {
    cleanup(root);
    cleanup(tr.dir);
  }
});

// ── AC5: the vocabulary does not re-use the neighbouring carriers' words (hard rule 8) ───────────

/**
 * The two NEIGHBOURING carriers' record vocabularies, transcribed with their definition sites. The
 * janitor's own side is NOT transcribed here — it is read from the script's single declaration via
 * `--vocabulary-json`, so this list can never drift into a second copy of the janitor's own words.
 */
const NEIGHBOUR_KEYS = ["form", "shape"];
const NEIGHBOUR_VALUES = [
  // .quay/release-branch-finish.jsonl — release-branch-finish.sh, property 4:
  "none",
  "merged",
  "tagged",
  "cut",
  // …plus the finish carrier's THIRD licence form, added with the third producer
  // (gap-ac271-dist-publish-scratch-branch-outlives-its-build): the orphan publish artifact.
  // It belongs here for the same reason the other four do — so the janitor's own licence value
  // can never be a second spelling of a finish `form=`.
  "orphan-artifact",
  // .quay/release-reading-sandbox.jsonl — release-reading-sandbox.ts:
  "release-branch",
  "non-release-branch",
];

/**
 * The mechanical assertion. Returns the list of collisions (empty ⇒ the vocabulary is its own).
 * ⛔ Pure and total: it is exercised against a deliberately-collapsed vocabulary below, so this
 * check is proved ABLE to fail (hard rule 4) rather than merely observed to pass.
 */
function vocabularyCollisions(v) {
  const collisions = [];
  for (const k of v.keys) if (NEIGHBOUR_KEYS.includes(k)) collisions.push(`key:${k}`);
  const values = [
    ...(v.dispositions ?? []),
    ...(v.passDispositions ?? []),
    ...(v.licenseKinds ?? []),
  ];
  for (const val of values) if (NEIGHBOUR_VALUES.includes(val)) collisions.push(`value:${val}`);
  return collisions;
}

test("AC5: the janitor's record vocabulary is disjoint from the neighbours' form= / shape=", () => {
  const r = run(["--vocabulary-json"]);
  assert.equal(r.status, 0);
  const v = JSON.parse(r.stdout);

  // (a) the check can take FALSE — a collapsed vocabulary is reported, not waved through.
  assert.deepEqual(vocabularyCollisions({ ...v, keys: [...v.keys, "form"] }), ["key:form"]);
  assert.deepEqual(vocabularyCollisions({ ...v, dispositions: [...v.dispositions, "tagged"] }), [
    "value:tagged",
  ]);
  assert.deepEqual(vocabularyCollisions({ ...v, licenseKinds: [...v.licenseKinds, "none"] }), [
    "value:none",
  ]);

  // (b) the real declaration has no collision at all.
  assert.deepEqual(vocabularyCollisions(v), []);
  // (c) and it really is its own vocabulary, not an empty list that trivially passes.
  assert.ok(v.keys.length >= 6 && v.dispositions.length === 5 && v.passDispositions.length === 5);
  // (c′) AC4 of gap-ac271-dist-publish-scratch-branch-outlives-its-build: the two new licence
  //      values are DECLARED (so `--vocabulary-json` is the surface a reader can compare), and each
  //      is exercised by a real pass above — a value that only exists in this list would be a
  //      declaration with no producer.
  for (const kind of ["publish-artifact", "in-flight"]) {
    assert.ok(v.licenseKinds.includes(kind), `licence kind '${kind}' must be declared`);
    assert.ok(!NEIGHBOUR_VALUES.includes(kind), `licence kind '${kind}' must not reuse a neighbour word`);
  }
  // (d) the pass-level words are a DISJOINT set from the branch-level ones (so a pass line can never
  //     be read as a branch decision).
  for (const p of v.passDispositions) assert.ok(!v.dispositions.includes(p), `pass word reused: ${p}`);
});

// ── dry-run: decides, mutates nothing, records nothing ───────────────────────────────────────────

test("dry-run decides and prints without mutating or recording", () => {
  const root = makeRepo("dry");
  const t = tempTrace("dry");
  try {
    makeRedTaggedBranch(root, "release/dry", "v-dry");

    const r = runJson(["--root", root, "--trace", t.file, "--dry-run"]);
    assert.equal(r.status, 0);
    assert.equal(r.payload?.decisions?.[0]?.disposition, "finished-via-carrier");
    assert.equal(branchExists(root, "release/dry"), true, "a dry run must delete nothing");
    assert.equal(existsSync(t.file), false, "a dry run must record nothing");
    assert.equal(existsSync(join(root, ".quay", "release-branch-finish.jsonl")), false);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

// ── idempotence: a second pass finds nothing red ─────────────────────────────────────────────────

test("a second pass over an already-clean repo reports pass-clean", () => {
  const root = makeRepo("idem");
  const t = tempTrace("idem");
  try {
    makeRedTaggedBranch(root, "release/once", "v-once");

    assert.equal(run(["--root", root, "--trace", t.file]).status, 0);
    assert.deepEqual(releaseBranches(root), [], "the janitor's run must leave AC-271's enumeration empty");

    const second = runJson(["--root", root, "--trace", t.file]);
    assert.equal(second.status, 0);
    assert.equal(second.payload?.verdict, "clean");
    assert.equal(second.payload?.branchCount, 0);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

// ── AC3/AC5 (gap-ac271-dist-publish-scratch-branch-outlives-its-build) ──────────────────────────
//
// THE THIRD PRODUCER. The janitor's licences above cover the two producers the earlier tasks knew
// about — the release CUT (merged / tagged) and the READING probe (never writes a ref). `dist`
// publishing is a third one: `publish-dist-branch.sh` builds an ORPHAN commit and force-updates a
// free-named local branch, and its cleanup removes only the throwaway worktree. When that name is
// release-shaped the criterion enumerates it, and every existing licence is FALSE by construction
// (an orphan has no parent, so it is never merged back; nothing tags it), so the branch stayed red
// for 1537 consecutive readings. The new licence is DELIBERATELY NARROW — it recognises the
// publisher's own artifact by FOUR independent properties — and every arm below is a control on
// one of them, plus the two negatives AC3 names.

/** The bytes the publisher's commit body really carries (verbatim from publish-dist-branch.sh). */
const PUBLISHER_PROVENANCE = "Built by plugin/scripts/publish-dist-branch.sh (DIR-108/M172)";

/**
 * Build a branch with EXACTLY the publisher's output shape: a ROOT commit (no parent) whose tree
 * is the assembled plugin artifact (`.claude-plugin/plugin.json` at the root, ⛔ no `tasks/`) and
 * whose message carries the publisher's provenance block. Mirrors `git checkout --orphan` +
 * `git rm -rf .` + one commit, which is how the real script assembles it.
 */
function makeOrphanArtifactBranch(root, branch, opts = {}) {
  const withProvenance = opts.withProvenance !== false;
  const withTasks = opts.withTasks === true;
  const body = withProvenance
    ? `dist-plugin: build from deadbeef\n\n${PUBLISHER_PROVENANCE} via\nplugin/scripts/sync-vendor.sh from packages/quay/{bin,src} at deadbeef.\n`
    : "some other orphan commit with no publisher provenance\n";
  assert.equal(git(root, "checkout", "-q", "--orphan", branch).status, 0);
  git(root, "rm", "-rf", "--quiet", "--ignore-unmatch", ".");
  mkdirSync(join(root, ".claude-plugin"), { recursive: true });
  writeFileSync(join(root, ".claude-plugin", "plugin.json"), '{"name":"quay","version":"0.0.1"}\n', "utf8");
  mkdirSync(join(root, "vendor", "quay", "dist"), { recursive: true });
  writeFileSync(join(root, "vendor", "quay", "dist", "quay.js"), "// built bundle\n", "utf8");
  if (withTasks) {
    mkdirSync(join(root, "tasks"), { recursive: true });
    writeFileSync(join(root, "tasks", "x.md"), "leaked\n", "utf8");
  }
  assert.equal(git(root, "add", "-A").status, 0);
  assert.equal(git(root, "commit", "-q", "-m", body).status, 0);
  const tip = git(root, "rev-parse", "HEAD").stdout.trim();
  assert.equal(git(root, "checkout", "-q", "develop").status, 0);
  return tip;
}

/**
 * The AC-271 criterion, read VERBATIM from its single source (`goals/AC-271-*.md`). AC3(b) demands
 * the criterion still exit 1 on the control fixture — i.e. the new licence did not widen the
 * long-term guarantee. Reading it from the goal file (rather than transcribing the python program
 * here) is what makes that claim "逐字" instead of "a copy that agrees with itself".
 */
function ac271CriterionProgram() {
  const goalsDir = join(repoRoot, "goals");
  const name = readdirSync(goalsDir).find((n) => n.startsWith("AC-271-"));
  assert.ok(name, "goals/AC-271-*.md must exist — the criterion is its single source");
  const text = readFileSync(join(goalsDir, name), "utf8");
  const m = /^criterion: >-\n([\s\S]*?)\n^expect:/m.exec(text);
  assert.ok(m, "the AC-271 criterion block must be readable verbatim from its goal file");
  const lines = m[1].split("\n").map((l) => (l.startsWith("  ") ? l.slice(2) : l));
  // The declared form is `python3 - <<'P' … P` — a shell heredoc wrapping the program the gate
  // runs. Take the body VERBATIM (⛔ no re-indent, no re-wrap): the point is to run the criterion's
  // own bytes, not a paraphrase of them.
  const start = lines.findIndex((l) => /^python3 - <<'P'\s*$/.test(l));
  assert.notEqual(start, -1, "the criterion must open with the declared `python3 - <<'P'` heredoc");
  const end = lines.findIndex((l, i) => i > start && l.trim() === "P");
  assert.notEqual(end, -1, "the criterion's heredoc must be terminated by its own `P` line");
  const body = lines.slice(start + 1, end).join("\n");
  assert.match(body, /CAUSE=release-branch-not-parked-on-a-tag/, "the extracted program must be the criterion itself");
  return body;
}

function runAc271Criterion(root) {
  const r = spawnSync("python3", ["-"], { cwd: root, input: ac271CriterionProgram(), encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

test("AC3: the publisher's orphan artifact is FINISHED through the carrier — and the criterion is not relaxed", () => {
  const root = makeRepo("orphan-artifact");
  const t = tempTrace("orphan-artifact");
  try {
    const artifactTip = makeOrphanArtifactBranch(root, "release/hotfix-artifact");
    // (b) THE CONTROL NEGATIVE: a release branch with real HISTORY, unmerged and untagged — the
    // "deleting it would lose work" shape AC-271 must keep catching.
    assert.equal(git(root, "checkout", "-q", "-b", "release/v0.0.0-nc", "develop").status, 0);
    assert.equal(git(root, "commit", "-q", "--allow-empty", "-m", "real work, not a publish artifact").status, 0);
    assert.equal(git(root, "checkout", "-q", "develop").status, 0);

    assert.deepEqual(releaseBranches(root), ["release/hotfix-artifact", "release/v0.0.0-nc"]);

    const r = runJson(["--root", root, "--trace", t.file]);
    const byBranch = new Map((r.payload?.decisions ?? []).map((d) => [d.branch, d]));

    // (a) the artifact: licensed by the NEW arm and ended THROUGH the carrier (never by this file).
    assert.equal(byBranch.get("release/hotfix-artifact")?.disposition, "finished-via-carrier", r.stderr);
    assert.equal(byBranch.get("release/hotfix-artifact")?.license, "publish-artifact");
    assert.equal(byBranch.get("release/hotfix-artifact")?.exit, 10);
    assert.equal(byBranch.get("release/hotfix-artifact")?.sha, artifactTip);
    assert.equal(branchExists(root, "release/hotfix-artifact"), false, "the artifact branch must be gone");

    // …and the deletion left a CARRIER record (hard rule 9: no zero-trace disappearance).
    const carrierLine = readTrace(join(root, ".quay", "release-branch-finish.jsonl")).find(
      (l) => l.branch === "release/hotfix-artifact",
    );
    assert.ok(carrierLine, "the artifact delete must go through release-branch-finish.sh, which records it");
    assert.equal(carrierLine.form, "orphan-artifact");
    assert.equal(carrierLine.result, "deleted-local");
    assert.equal(carrierLine.sha, artifactTip);

    // (b) the control negative: STILL left alone, and the criterion still takes the value FALSE.
    assert.equal(byBranch.get("release/v0.0.0-nc")?.disposition, "left-alone-no-license");
    assert.equal(byBranch.get("release/v0.0.0-nc")?.license, "no-license");
    assert.equal(branchExists(root, "release/v0.0.0-nc"), true, "a real unmerged commit must survive");
    assert.equal(r.status, 3, "the left-alone branch must still win the run verdict");
    const criterion = runAc271Criterion(root);
    assert.equal(
      criterion.status,
      1,
      `AC-271 must still be able to fail on this fixture — the licence may not widen the guarantee:\n${criterion.stdout}\n${criterion.stderr}`,
    );
    assert.match(criterion.stderr, /CAUSE=release-branch-not-parked-on-a-tag/);
    assert.match(criterion.stderr, /release\/v0\.0\.0-nc/);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

test("AC3: an orphan WITHOUT the publisher provenance is left alone (the licence is not 'any orphan')", () => {
  const root = makeRepo("orphan-noprov");
  const t = tempTrace("orphan-noprov");
  try {
    makeOrphanArtifactBranch(root, "release/orphan-noprov", { withProvenance: false });
    const r = runJson(["--root", root, "--trace", t.file]);
    const d = (r.payload?.decisions ?? []).find((x) => x.branch === "release/orphan-noprov");
    assert.equal(d?.disposition, "left-alone-no-license");
    assert.equal(d?.license, "no-license");
    assert.equal(branchExists(root, "release/orphan-noprov"), true);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

test("AC3: an artifact-shaped orphan that still carries tasks/ is NOT a publish artifact", () => {
  const root = makeRepo("orphan-tasks");
  const t = tempTrace("orphan-tasks");
  try {
    makeOrphanArtifactBranch(root, "release/orphan-tasks", { withTasks: true });
    const r = runJson(["--root", root, "--trace", t.file]);
    const d = (r.payload?.decisions ?? []).find((x) => x.branch === "release/orphan-tasks");
    assert.equal(d?.disposition, "left-alone-no-license");
    assert.equal(branchExists(root, "release/orphan-tasks"), true);
  } finally {
    cleanup(root);
    cleanup(t.dir);
  }
});

test("AC3c: an IN-FLIGHT scratch branch is not deleted, and reads apart from the no-license state", async () => {
  const root = makeRepo("inflight");
  const t = tempTrace("inflight");
  // A live process whose pid appears in the branch name — exactly the window in which a publisher
  // still owns its branch. `kill -0` from the janitor is the same probe a human would run.
  const sleeper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { stdio: "ignore" });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    makeOrphanArtifactBranch(root, `release/cut-preflight-artifact-${sleeper.pid}`);
    // The second half of the same rule: a branch held as a WORKTREE's HEAD is in flight by
    // structure, whatever its name says.
    makeOrphanArtifactBranch(root, "release/held-by-worktree");
    const wtPath = join(root, "..", `janitor-held-${process.pid}`);
    assert.equal(git(root, "worktree", "add", "-q", wtPath, "release/held-by-worktree").status, 0);

    const r = runJson(["--root", root, "--trace", t.file]);
    const byBranch = new Map((r.payload?.decisions ?? []).map((d) => [d.branch, d]));

    for (const b of [`release/cut-preflight-artifact-${sleeper.pid}`, "release/held-by-worktree"]) {
      assert.equal(byBranch.get(b)?.disposition, "left-alone-in-flight", `${b} must be left alone:\n${r.stderr}`);
      assert.equal(byBranch.get(b)?.license, "in-flight");
      assert.equal(branchExists(root, b), true, `${b} must survive an in-flight pass`);
    }
    assert.equal(r.payload?.verdict, "left-alone-in-flight");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /CAUSE=release-branch-janitor-left-alone-in-flight/);

    // The in-flight reading must be DISTINGUISHABLE from the no-license reading (AC3c), not a
    // second spelling of it: a plain unmerged branch in the SAME fixture keeps the old state.
    assert.equal(git(root, "checkout", "-q", "-b", "release/v0.0.0-nc", "develop").status, 0);
    assert.equal(git(root, "commit", "-q", "--allow-empty", "-m", "real work").status, 0);
    assert.equal(git(root, "checkout", "-q", "develop").status, 0);
    const r2 = runJson(["--root", root, "--trace", t.file]);
    const d2 = new Map((r2.payload?.decisions ?? []).map((d) => [d.branch, d]));
    assert.equal(d2.get("release/v0.0.0-nc")?.disposition, "left-alone-no-license");
    assert.notEqual(d2.get("release/v0.0.0-nc")?.disposition, d2.get("release/held-by-worktree")?.disposition);
    assert.notEqual(d2.get("release/v0.0.0-nc")?.license, d2.get("release/held-by-worktree")?.license);
    git(root, "worktree", "remove", "--force", wtPath);
  } finally {
    sleeper.kill();
    cleanup(root);
    cleanup(t.dir);
  }
});

/**
 * A `git` shim that fails ONE read, chosen by a marker argument, and execs the real git otherwise.
 * This is the AC5 injection: the branch is a genuine publish artifact, so the ONLY thing that can
 * stop the delete is the read the shim breaks.
 */
function makeGitReadShim(tag, marker) {
  const dir = mkdtempSync(join(tmpdir(), `janitor-shim-${tag}-`));
  const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(
    join(dir, "git"),
    [
      "#!/bin/sh",
      'for a in "$@"; do',
      `  if [ "$a" = "${marker}" ]; then`,
      `    echo "shim: cannot read ${marker}" >&2`,
      "    exit 128",
      "  fi",
      "done",
      `exec "${realGit}" "$@"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  return dir;
}

test("AC5: an unreadable REMOTE REF TABLE is an instrument failure, never 'not a publish artifact'", () => {
  const root = makeRepo("shim-remote");
  const t = tempTrace("shim-remote");
  const shim = makeGitReadShim("remote", "refs/remotes/");
  try {
    const tip = makeOrphanArtifactBranch(root, "release/hotfix-artifact");
    const broken = run(["--root", root, "--trace", t.file], { env: { ...process.env, PATH: `${shim}:${process.env.PATH}` } });
    assert.equal(broken.status, 2, `an unreadable remote ref table is its own exit code:\n${broken.stdout}\n${broken.stderr}`);
    assert.match(broken.stderr, /CAUSE=release-branch-janitor-publish-artifact-unreadable/);
    assert.match(broken.stderr, /remote-ref-table/);
    assert.equal(branchExists(root, "release/hotfix-artifact"), true, "nothing may be deleted on an instrument failure");
    assert.equal(
      existsSync(join(root, ".quay", "release-branch-finish.jsonl")),
      false,
      "the carrier must not have been invoked",
    );
    assert.equal(existsSync(t.file), false, "an instrument failure records no pass line");
    assert.equal(git(root, "rev-parse", "refs/heads/release/hotfix-artifact").stdout.trim(), tip);

    // the SAME fixture with a healthy PATH is green — so the shim is what changed the reading.
    const healthy = runJson(["--root", root, "--trace", t.file]);
    assert.equal(healthy.status, 0);
    assert.equal(healthy.payload?.decisions?.[0]?.disposition, "finished-via-carrier");
  } finally {
    cleanup(shim);
    cleanup(root);
    cleanup(t.dir);
  }
});

test("AC5: an unreadable PUBLISHER PROVENANCE is an instrument failure too (both reads are named)", () => {
  const root = makeRepo("shim-prov");
  const t = tempTrace("shim-prov");
  const shim = makeGitReadShim("prov", "--format=%B");
  try {
    makeOrphanArtifactBranch(root, "release/hotfix-artifact");
    const broken = run(["--root", root, "--trace", t.file], { env: { ...process.env, PATH: `${shim}:${process.env.PATH}` } });
    assert.equal(broken.status, 2);
    assert.match(broken.stderr, /CAUSE=release-branch-janitor-publish-artifact-unreadable/);
    assert.match(broken.stderr, /publisher-provenance/);
    assert.equal(branchExists(root, "release/hotfix-artifact"), true);
    assert.equal(existsSync(t.file), false);
  } finally {
    cleanup(shim);
    cleanup(root);
    cleanup(t.dir);
  }
});

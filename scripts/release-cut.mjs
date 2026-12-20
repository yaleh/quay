// release-cut.mjs — the RENDERER behind `bash plugin/scripts/release-cut.sh`: CUT A RELEASE, as one
// command instead of a remembered sequence.
//
// SPEC: orchestration/SPEC-release-and-hotfix-branching-2026-09-15.md §4 (release-branch protocol)
// and §12 (VERSION single source + build-mode suffix resolution). ADR-004: the protocol was prose,
// and prose gets paraphrased away — measured cost 2026-09-24: the v0.12.0 cut was performed as ~12
// hand-remembered steps, two of which bit:
//   1. `release-branch-finish.sh` needs HEAD == base (`develop`), so it could not be run from the
//      main checkout (HEAD=author) ⇒ the cut moved into an INDEPENDENT CLONE at
//      /data/scratch/yale/quay-release-cut-v0120;
//   2. the finish record then landed in THAT clone's `.quay/` — the main checkout's ledger last line
//      stayed at 2026-09-20 (AC-320 exists precisely because of this);
//   3. the next-version bump necessarily edited `docs/analysis/quay-init-closure-ratchet.baseline.json` (retired since — gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch)
//      (the bump changes `plugin/.claude-plugin/plugin.json`, a laydown source), which the prose
//      never mentioned — the cutter discovered it on the spot.
//
// What this command does, IN ORDER (each step's failure carries its OWN `CAUSE=` and exit code):
//   1. preflight — REFUSING checks, all read-only —
//        tag `v<version>` must not exist            CAUSE=release-cut-tag-exists
//        `--root` must be version-consistent        CAUSE=release-cut-version-inconsistent
//        `--root` must have no tracked edits        CAUSE=release-cut-dirty-tree
//        `develop` must resolve and not be BEHIND `origin/develop`
//                                                   CAUSE=release-cut-base-unresolvable /
//                                                   release-cut-develop-behind-remote /
//                                                   release-cut-develop-sync-unreadable
//        the artifact built from `--base` must be within release.yml's shipped-set SIZE CEILING
//        (a real local build; the ONE preflight that creates throwaway refs — it removes them again
//        on every path, and ⛔ never touches `--root`'s tree)
//                                                   CAUSE=release-cut-shipped-set-ceiling-exceeded /
//                                                   release-cut-shipped-set-precheck-unavailable
//   preflight ⑦ — the ONE preflight step that is NOT read-only and CANNOT refuse: `--base`'s last
//        DECISIVE CI run is read from `.quay/ci-runs.jsonl`, PRINTED, and (on a real cut) appended to
//        `.quay/release-cut-preflight.jsonl`                      ⛔ NO CAUSE=, no exit code
//        WHY A RECORD AND NOT A GATE — SPEC §4.2 (「develop 的上一次 decisive CI 必须是绿」) is
//        deliberately NOT enforced. §4.2's own text forbade using it to block while AC-265 was unmet;
//        AC-265 is now `achieved`, but the deadlock that exemption existed for is live (develop's CI
//        was red five straight days from 2026-10-10 for purely environmental reasons). A hard gate
//        would codify "the environment twitched ⇒ no release, ever" — and 硬规则 12 names the shape
//        of that jam (each precondition reasonable alone; chained, "永远差最后一步"). So this step
//        only makes the reading VISIBLE and carries it into the cut's own trace.
//        ⛔ Nothing here — the reading, the print, or the append — may ever refuse a cut.
//   2. create a LINKED WORKTREE on `develop` (⛔ never an independent clone, ⛔ never a branch
//      switch in the main checkout) — `release-branch-finish.sh --cut` requires HEAD == base, and
//      the main checkout is normally NOT on `develop`;
//   3. cut the release branch there and land it in ONE invocation:
//      `release-branch-finish.sh release/v<version> --cut --tag v<version> --root <worktree>`
//      (merge back → tag the merge point → delete the branch — the SPEC's last three steps);
//   4. push the tag and `develop`;
//   5. dispatch `release.yml` on the tag — with an EXPLICIT `--ref` (see the `--dispatch-ref`
//      paragraph below) — and echo the run URL;
//   6. bump `VERSION` on `develop` to the NEXT version + `stamp-version.ts` + re-anchor the
//      closure-ratchet baseline, and commit;
//   7. remove the worktree it created.
//
// ⛔ The record's landing root is NOT a parameter of this script's own choice: the finish step is
// invoked with `--root <worktree>`, and `release-branch-finish.sh` resolves its ledger to the
// checkout that OWNS the shared git dir ⇒ the MAIN checkout's `.quay/release-branch-finish.jsonl`.
// The dry run prints that absolute path (asked of the carrier itself via `--trace-path`, so there
// is ONE derivation) — a reader can check the landing without running anything.
//
// ── `--ref`: WHICH release.yml GOVERNED THE RUN (the implicit-default defect this fixes) ────────
// Measured 2026-10-10 by the v0.18.0 release incident. `gh workflow run release.yml -f tag=<tag>`
// WITHOUT `--ref` runs the workflow file on the repository's DEFAULT BRANCH, and here the default
// branch is the release line — which only advances when a release finishes FULLY GREEN. So release N
// was always judged by release N−1's DEFINITION:
//   • v0.17.0's run 37620677788 executed `verify-plugin-channel` with 13 steps and NO assertions
//     step, although v0.17.0's own tree already carried that step — it ran v0.16.0's file;
//   • `git diff v0.17.0 v0.18.0 -- .github/workflows/release.yml` is 14 insertions / 13 deletions,
//     and v0.18.0's run was the FIRST to execute the new step — where it failed.
// Two distinct harms, both from the same implicitness:
//   (a) a step can first execute during a REAL release (`.github/workflows/ci.yml` never runs
//       `verify-plugin-channel-assertions` — grep is empty — so the release is its debut), and
//   (b) SELF-LOCK: if the broken file is release.yml itself, fixing it does not help, because the
//       fix is not on the release line and that line cannot be advanced while the release keeps failing.
// The fix is to STOP DERIVING the ref silently: `--dispatch-ref <ref>` names it, and the preflight
// states in plain words which definition will govern the run and how it differs from the tree the
// tag names (P2 — visibility, hard rule 9: make the effective definition OBSERVABLE instead of
// leaning on a default-branch semantic). The default is the TAG ITSELF: the run is then governed by
// exactly the tree the tag names, so re-dispatching one tag reproduces one verdict — the property
// release.yml's own IDEMPOTENCY contract assumes. `--dispatch-ref develop` gates on the current
// mainline instead (fix the gate forward, push develop, re-dispatch the same tag) at the price of
// unbinding gate from artifact. ⛔ Which of the two is POLICY is a human ruling (task
// gap-release-workflow-definition-lags-one-release AC1); this flag makes either one a flag away
// rather than a silenced default.
// ⛔ The comparison below is against `--base`, ⛔ never against `refs/tags/<tag>`: the tag does not
// exist yet when the preflight runs (step 2 creates it at `--base`'s merge point), and by
// construction that merge point carries `--base`'s tree — reading a nonexistent ref would report
// "unreadable" for the ordinary, correct case.
//
// ── WHY THIS IS A `.mjs` AND THE `.sh` IS A THIN ENTRY (read before "simplifying" it back) ──────
// The one-command interface is WRITTEN DOWN as `bash plugin/scripts/release-cut.sh` — in this task's
// AC, in SPEC §4/§12, in `capability-catalog-declarations.json`'s key, and in the
// `experiments/quay-perpetual-stream/scripts/` symlink twin. That entry form is kept.
// What is NOT free is putting the implementation INSIDE the `.sh`:
//   `plugin/sh-census-baseline.json` is a SHRINK-ONLY ratchet whose `embeddedInterpreterLines` axis
//   charges a tracked `.sh` its WHOLE code-line count the moment it contains ONE counted invocation
//   (`node` with `--experimental-strip-types` / `-e` / a `.ts` argument), doubled here because the
//   experiments twin is a symlink that is counted per-path. The committed baseline is exactly the
//   current reading (zero slack), and both escape hatches — self-exempting the human-curated
//   `plugin/sh-census-exceptions.txt`, or raising a shrink-only baseline — are gate-gaming, so
//   neither is taken. The census's axis is "is this `.sh` a PROGRAM or GLUE?", and the honest way to
//   answer it is the repo's own thin-entry shape (`capability-catalog.sh`, `cap-from-gate.sh`): the
//   `.sh` resolves itself and execs a renderer, carrying none of the logic.
//   The renderer is plain ESM (⛔ not `--experimental-strip-types`) for a SECOND, independent
//   reason: a release tool must run under the `node` on PATH at cut time, and type-stripping needs
//   Node ≥22.6 while ESM needs none — the same "the Node-20-safe entry" rationale the repo already
//   documents for `scripts/stamp-version.mjs` (which `sync-vendor.sh` reaches the same way).
// The `.sh` header is the `--help` surface (`gate-script-lib.sh` `tool_help` prints it); this file's
// usage block below is for direct invocation.
//
// Usage:
//   node plugin/scripts/release-cut.mjs <version> [--root <repo>] [--worktree <path>]
//                  [--remote <name>] [--base <ref>] [--dispatch-ref <ref>]
//                  [--allow-workflow-drift] [--allow-shipped-set-ceiling]
//                  [--no-push] [--no-dispatch] [--dry-run]
//   <version>    bare X.Y.Z (⛔ no leading `v`, no suffix) — tag = v<version>, branch = release/v<version>
//   --root       the checkout to cut from (default: the MAIN checkout of the repo this script
//                lives in — `git rev-parse --git-common-dir`'s parent, so running this from a
//                linked worktree still cuts from the main checkout)
//   --worktree   where the linked worktree is created (default:
//                <dirname root>/<basename root>-worktrees/release-v<version>)
//   --remote     the remote to push to (default: origin)
//   --base       the ref the cut merges back into (default: develop)
//   --dispatch-ref <ref>
//                the ref `gh workflow run release.yml` is dispatched AGAINST (default: the release
//                tag itself, i.e. `--ref v<version>`). This decides WHICH copy of release.yml
//                governs the run — 🚫 omitting `--ref` would silently run the DEFAULT BRANCH's copy,
//                i.e. the PREVIOUS release's definition. `--dispatch-ref develop` gates on the
//                current mainline instead of on the tagged tree.
//   --allow-workflow-drift
//                proceed even when the governing release.yml differs from the tree the tag names;
//                without it that difference is a REFUSED preflight (see --dispatch-ref)
//   --allow-shipped-set-ceiling
//                proceed even when the artifact built from `--base` exceeds the shipped-set size
//                ceiling that release.yml's shipped-set-clean will apply to the tag; without it that
//                reading is a REFUSED preflight (release-cut-shipped-set-ceiling-exceeded). The
//                reading is printed either way
//   --no-push    do not push (steps 4 and 6's push) — used by tests and by offline cuts
//   --no-dispatch do not run `gh workflow run release.yml`
//   --dry-run    run every READ-ONLY preflight, print the whole plan (worktree path, the
//                `--root` the finish step gets, the ledger's absolute path, the bump and the
//                ratchet re-anchor), mutate NOTHING, exit 0 when the preflight passes
//
// Exit codes:
//   0  the cut completed (or the dry run's preflight passed)
//   1  a step AFTER the preflight failed (merge/tag/push/dispatch/bump) — CAUSE= names which; the
//      cut may be partially landed, and each such CAUSE= says what is already true
//   2  usage error, or a preflight failed — nothing was created
//
// ⛔ This command does NOT decide the version: `<version>` is required and is never parsed out of
// a branch name or guessed from VERSION (the same rule release-branch-finish.sh follows).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ── the checkout THIS tool ships in (⛔ never `--root`) ────────────────────────────────────────
// In production the two are the same object (`--root` defaults to this tool's own main checkout).
// They differ only when `--root` names another tree (a fixture, or a deliberate cross-checkout cut),
// and there the pair that ships together must be the pair that runs: a newer release-cut driving an
// older `release-branch-finish.sh` would pass flags the carrier does not understand (`--trace-path`),
// and the failure would look like a broken carrier rather than a version skew. What IS judged from
// `--root` is the TREE: the checker takes `--root`, so the tree under test supplies its own VERSION
// and its own carrier files — only the table that reads them comes from here.
//
// `realpathSync` on the module file, not `import.meta.url` verbatim: the experiments-side twin is a
// SYMLINK, and an entry that resolved its siblings through whichever path it was invoked by would
// look for `release-branch-finish.sh` under `experiments/…/scripts/`.
const SELF = fs.realpathSync(fileURLToPath(import.meta.url));
const SCRIPT_DIR = path.dirname(SELF);
const SCRIPT_ROOT = path.dirname(path.dirname(SCRIPT_DIR));

/** Fail with the ONE shape every step uses: `CAUSE=<token> — <what is true>`, on stderr, exit <code>. */
function fail(cause, message, code) {
  process.stderr.write(`CAUSE=${cause} — ${message}\n`);
  process.exit(code);
}

/** A child process read whole. Never throws: a spawn error is reported as a non-zero status. */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  return { status: r.status ?? (r.error ? 127 : 1), stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/**
 * The tail of a failed child's OWN diagnostic output, for folding into the caller's `CAUSE=`.
 *
 * ⛔ BOTH streams are read, deliberately. A repo checker built on `gate-script-base.ts`'s
 * `emitVerdict` family reports on **stdout** by default (`NOT-EVALUATED: …` / `FAIL: …`), while Node
 * and `bash` report their own errors on stderr. Capturing only one half would make the CAUSE text
 * depend on which stream the child happened to pick — and a child that is silent on the half you
 * captured reads exactly like a child that said nothing at all (硬规则 5: a search is only
 * conclusive over a COMPLETE source; 硬规则 3b: "could not read the reason" must not share an output
 * shape with "there was no reason"). Measured 2026-10-04 on a tool that put the ONLY copy of its
 * reason on stdout and exited 3 — capturing stderr alone would have shown just Node's
 * MODULE_TYPELESS warning.
 *
 * `(no output on stdout or stderr)` is its own value, never conflated with a short-but-real tail.
 *
 * ⛔ It keeps BOTH ends when it must clip. The reason this matters is measured, not stylistic: the
 * verdict token (`NOT-EVALUATED: …` / `FAIL: …`) sits at the HEAD of the child's stdout, and the noise
 * that pushes the text past `max` is Node's own MODULE_TYPELESS warning on stderr — whose length grows
 * with the RESOLVED SCRIPT PATH. A front-only clip therefore dropped the very verdict it exists to
 * carry once the child ran from a long worktree path (measured 2026-10-05: a 100-char worktree path put
 * `joined` at 815 > 800, and `…${slice(-800)}` began mid-token at `…LUATED`). Both ends survive now.
 */
export function diagnosticTail(r, max = 800) {
  const out = typeof r.stdout === "string" ? r.stdout.trim() : "";
  const err = typeof r.stderr === "string" ? r.stderr.trim() : "";
  const parts = [];
  if (out) parts.push(`stdout: ${out}`);
  if (err) parts.push(`stderr: ${err}`);
  if (parts.length === 0) return "the child wrote nothing to stdout or stderr";
  const joined = parts.join(" | ");
  if (joined.length <= max) return joined;
  const head = joined.slice(0, Math.ceil(max / 2));
  const tail = joined.slice(-Math.floor(max / 2));
  return `${head} … ${tail}`;
}

// ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): the
// `diff --numstat` reading below compares a path cell against WORKFLOW_PATH, and git C-quotes
// non-ASCII pathnames by default — a quoted cell never equals the path it is asked about.
const git = (dir, ...args) => run("git", ["-C", dir, "-c", "core.quotepath=false", ...args]);

/**
 * The MAIN checkout of a checkout: the parent of its shared git dir.
 * Same order-independent derivation as `plugin/scripts/repo-root.ts` `mainCheckoutRoot`
 * (⛔ never `git worktree list`'s first entry — that order is not guaranteed). Used for TWO things:
 * the default `--root` (so running this from a linked worktree still cuts from the main checkout)
 * and the display of where the finish record lands. Returns "" when it cannot be derived.
 */
function mainRootOf(dir) {
  let commonDir = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim();
  if (!commonDir) {
    const raw = git(dir, "rev-parse", "--git-common-dir").stdout.trim();
    if (!raw) return "";
    commonDir = path.isAbsolute(raw) ? raw : path.join(dir, raw);
  }
  try {
    return fs.realpathSync(path.dirname(commonDir));
  } catch {
    return "";
  }
}

const USAGE =
  "用法: bash plugin/scripts/release-cut.sh <X.Y.Z> [--root <repo>] [--worktree <path>] " +
  "[--remote <name>] [--base <ref>] [--dispatch-ref <ref>] [--allow-workflow-drift] " +
  "[--allow-shipped-set-ceiling] [--no-push] [--no-dispatch] [--dry-run]\n";

const argv = process.argv.slice(2);

// ── `--help` (the `.sh` entry intercepts it first and prints the full header; this is the direct
//    invocation's half, and it must carry no business side effect either) ───────────────────────
if (argv.includes("--help") || argv.includes("-h")) {
  process.stdout.write(USAGE);
  process.stdout.write("用法正本 = plugin/scripts/release-cut.sh 的头部注释（`bash plugin/scripts/release-cut.sh --help`）。\n");
  process.exit(0);
}

let version = "";
let root = "";
let worktree = "";
let remote = "origin";
let base = "";
let dispatchRefArg = "";
let allowWorkflowDrift = false;
let allowShippedSetCeiling = false;
let doPush = true;
let doDispatch = true;
let dryRun = false;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => (i + 1 < argv.length ? argv[++i] : "");
  switch (a) {
    case "--root": root = next(); break;
    case "--worktree": worktree = next(); break;
    case "--remote": remote = next(); break;
    case "--base": base = next(); break;
    case "--dispatch-ref": dispatchRefArg = next(); break;
    case "--allow-workflow-drift": allowWorkflowDrift = true; break;
    case "--allow-shipped-set-ceiling": allowShippedSetCeiling = true; break;
    case "--no-push": doPush = false; break;
    case "--no-dispatch": doDispatch = false; break;
    case "--dry-run": dryRun = true; break;
    default:
      if (a.startsWith("-")) {
        process.stderr.write(`release-cut: unknown option: ${a}\n`);
        process.exit(2);
      }
      version = a;
      break;
  }
}

if (!root) {
  root = mainRootOf(SCRIPT_DIR);
  if (!root) {
    fail(
      "release-cut-root-unresolvable",
      `could not derive the main checkout of '${SCRIPT_DIR}' (git rev-parse --git-common-dir failed); pass --root <repo> explicitly`,
      2,
    );
  }
}

// ── the DECLARED release-branch model (gap-release-branch-model-hardcoded-not-configurable) ────
// `release.baseline` / `release.tag_prefix` / `release.globs` come from `.quay/config.yml` (read by
// the ONE reader, `release-model-check.ts`), never from a hardcoded literal in this renderer. If the
// reader is absent or the `release:` section is unreadable, the cut REFUSES: a cutter that cannot
// say what the model is must not silently use quay's own (硬规则 3b).
function readReleaseModel(startDir) {
  const helper = path.join(SCRIPT_DIR, "release-model-check.ts");
  if (!fs.existsSync(helper)) {
    fail(
      "release-cut-release-model-unreadable",
      `the release-model reader is absent at '${helper}'; the baseline / tag prefix / branch globs this cut would use are UNKNOWN (the reader ships beside this renderer)`,
      2,
    );
  }
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", helper, "--print-model", "--root", startDir],
    { encoding: "utf8" },
  );
  if (r.status !== 0) {
    fail(
      "release-cut-release-model-unreadable",
      `could not read the DECLARED release model for '${startDir}' via ${path.basename(helper)} (exit ${r.status}): ${(r.stderr ?? "").trim()}`,
      2,
    );
  }
  const model = { baseline: "", tag_prefix: null, branch_prefix: null, globs: [] };
  for (const raw of (r.stdout ?? "").split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("baseline=")) model.baseline = line.slice("baseline=".length);
    else if (line.startsWith("tag_prefix=")) model.tag_prefix = line.slice("tag_prefix=".length);
    else if (line.startsWith("branch_prefix=")) model.branch_prefix = line.slice("branch_prefix=".length);
    else if (line.startsWith("glob=")) model.globs.push(line.slice("glob=".length));
  }
  // `branch_prefix` is judged by PRESENCE (null), not by emptiness: "" is a legitimate derivation
  // (every declared glob starts with `*`), while an ABSENT line means the reader predates the seam
  // and does not know the derivation — we then refuse, instead of deriving it a second time here
  // (硬规则 3b; routine `semantic-dedup-scan`, finding `release-branch-prefix`).
  if (model.baseline === "" || model.tag_prefix === null || model.branch_prefix === null || model.globs.length === 0) {
    fail(
      "release-cut-release-model-unreadable",
      `the model reader returned an incomplete model (baseline='${model.baseline}', tag_prefix=${model.tag_prefix === null ? "null" : `'${model.tag_prefix}'`}, branch_prefix=${model.branch_prefix === null ? "ABSENT (the reader beside this renderer predates the branch_prefix= seam)" : `'${model.branch_prefix}'`}, globs=${model.globs.length}); refusing to cut with a partially-read model`,
      2,
    );
  }
  return model;
}
const releaseModel = readReleaseModel(root);
if (!base) base = releaseModel.baseline;

// ⛔ There is deliberately NO local `releaseBranchPrefix` here. The derivation is exported by
// `release-model-check.ts` and arrives through the `--print-model` seam as `branch_prefix=` — the
// renderer is plain ESM (see "WHY THIS IS A `.mjs`") and cannot import that module, which is
// exactly the shape that invited a hand-copied second body until routine `semantic-dedup-scan`
// (finding `release-branch-prefix`, dupKind `byte-identical-body`) measured it.

// ── the version and the two names derived from it (⛔ the version is never guessed) ────────────
function badVersion(why) {
  process.stderr.write(`CAUSE=release-cut-bad-version — ${why}\n`);
  process.stderr.write(USAGE);
  process.exit(2);
}
if (!version) badVersion("'' is not a version — a bare X.Y.Z is required (this command does not guess one)");
if (!/^[0-9]/.test(version) || /[^0-9.]/.test(version) || version.includes("..") || version.endsWith(".")) {
  badVersion(
    `'${version}' is not a bare X.Y.Z version (leading 'v', a suffix like '-dev', or a non-numeric part is refused: this command does not guess what you meant)`,
  );
}
const parts = version.split(".");
if (parts.length !== 3) {
  badVersion(`'${version}' must have three numeric parts (X.Y.Z), got ${parts.length}`);
}
if (!parts.every((p) => /^[0-9]+$/.test(p))) {
  badVersion(`'${version}' parts must all be numeric: '${version}'`);
}
const [vMajor, vMinor] = parts;
const tag = `${releaseModel.tag_prefix}${version}`;
const branch = `${releaseModel.branch_prefix}${tag}`;
const nextVersion = `${vMajor}.${Number(vMinor) + 1}.0`;

// ── is `--root` a checkout at all? ─────────────────────────────────────────────────────────────
if (!fs.existsSync(path.join(root, ".git")) && git(root, "rev-parse", "--git-dir").status !== 0) {
  fail("release-cut-not-a-repo", `'--root ${root}' is not a git checkout; refusing to cut`, 2);
}
try {
  root = fs.realpathSync(root);
} catch {
  fail("release-cut-not-a-repo", `'--root ${root}' does not resolve to a readable directory`, 2);
}

// ── preflight (read-only; ⛔ nothing below this block runs if any check fails) ─────────────────
// ① the tag must not exist: re-pointing a version tag is the one thing a cut must never do.
if (git(root, "rev-parse", "--verify", "--quiet", `refs/tags/${tag}`).status === 0) {
  fail(
    "release-cut-tag-exists",
    `tag '${tag}' already exists in ${root}; pick the next version (⛔ this command never re-points an existing version tag)`,
    2,
  );
}

// ② the tree's version carriers must agree with `VERSION` — the tag is about to name exactly this
// tree, and `version-consistency-check.ts` is the EXTERNAL single-source judgment over it.
const checker = path.join(SCRIPT_ROOT, "scripts", "version-consistency-check.ts");
if (!fs.existsSync(checker)) {
  fail(
    "release-cut-version-checker-missing",
    `'${checker}' does not exist, so 'is this tree version-consistent?' cannot be asked; refusing to cut a tree this command cannot judge (hard rule 3b)`,
    2,
  );
}
const vc = run("node", ["--experimental-strip-types", checker, "--root", root]);
if (vc.status !== 0) {
  process.stderr.write(
    `CAUSE=release-cut-version-inconsistent — ${checker} --root ${root} exited ${vc.status}: the version carriers do not agree with VERSION, so the tag would name a tree whose version is already wrong; run scripts/stamp-version.ts (and fix VERSION) first. Output:\n`,
  );
  process.stderr.write(vc.stdout);
  if (!vc.stdout.endsWith("\n")) process.stderr.write("\n");
  process.stderr.write(vc.stderr);
  process.exit(2);
}

// ③ no tracked edits: the merge stage needs a clean tree, and "the tree I validated" must be the
// tree that gets tagged. Untracked files do not block a merge, so they are not judged here.
if (git(root, "status", "--porcelain", "--untracked-files=no").stdout.trim() !== "") {
  fail(
    "release-cut-dirty-tree",
    `tracked files are modified in ${root}; commit or stash them first (the cut tags the tree it validated, so a dirty tree makes that validation meaningless)`,
    2,
  );
}

// ④ `develop` must resolve, must be FREE to check out, and must not be BEHIND the remote.
if (git(root, "rev-parse", "--verify", "--quiet", `${base}^{commit}`).status !== 0) {
  fail("release-cut-base-unresolvable", `'--base ${base}' does not resolve to a commit in ${root}`, 2);
}
// The landing face merges INTO `$base` and therefore requires HEAD == `$base`, so the worktree this
// command creates must have `$base` checked out — and git refuses to check out one branch in two
// worktrees at once. So an occupied `$base` is a real precondition, not a nuisance: in this repo
// the main checkout normally sits on `author` and this never fires.
if (git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${base}`).status === 0) {
  const holders = [];
  for (const line of git(root, "worktree", "list", "--porcelain").stdout.split("\n")) {
    if (line.startsWith("worktree ")) holders.push({ wt: line.slice("worktree ".length).trim(), branch: "" });
    const m = /^branch (.*)$/.exec(line);
    if (m && holders.length > 0) holders[holders.length - 1].branch = m[1].trim();
  }
  const occupied = holders.filter((h) => h.branch === `refs/heads/${base}`).map((h) => h.wt);
  if (occupied.length > 0) {
    fail(
      "release-cut-base-checked-out",
      `'${base}' is already checked out at [${occupied.join(" ")}]; the cut must check '${base}' out in its own linked worktree (the landing face merges INTO '${base}' and requires HEAD == '${base}'), and git allows a branch in only ONE worktree. Check another branch out there first (in this repo the main checkout normally carries 'author')`,
      2,
    );
  }
}
// ... and it must not be BEHIND the remote: a tag cut from a baseline the remote has already moved
// past would ship a release missing commits that are already published. ⚠️ This reads the
// LAST-FETCHED remote baseline and never fetches (a cut must not need the network).
if (base === releaseModel.baseline && remote !== "" && doPush) {
  const remoteBaseRef = `refs/remotes/${remote}/${releaseModel.baseline}`;
  if (git(root, "rev-parse", "--verify", "--quiet", remoteBaseRef).status !== 0) {
    fail(
      "release-cut-develop-sync-unreadable",
      `'${remoteBaseRef}' does not resolve in ${root}, so 'is the baseline behind the remote?' cannot be answered; refusing to cut (an unanswerable check must not read as 'in sync'). Fetch first, or pass --no-push for a deliberately local cut`,
      2,
    );
  }
  const behindRaw = git(root, "rev-list", "--count", `${releaseModel.baseline}..${remoteBaseRef}`).stdout.trim();
  if (!/^[0-9]+$/.test(behindRaw)) {
    fail("release-cut-develop-sync-unreadable", `could not count ${releaseModel.baseline}..${remoteBaseRef} in ${root}`, 2);
  }
  if (Number(behindRaw) !== 0) {
    fail(
      "release-cut-develop-behind-remote",
      `'${remoteBaseRef}' carries ${behindRaw} commit(s) that local '${base}' does not; the cut would tag a tree missing already-published commits (fetch + merge, or pass --no-push for a deliberately local cut)`,
      2,
    );
  }
}

// ── preflight ⑤/P1+P2: WHICH release.yml will govern the run, and what that costs ─────────────
// `dispatchRef` is the ref `gh workflow run --ref` receives. Default: the tag itself (see the
// `--ref` block in the header) — the run is then governed by the very tree the tag names.
const dispatchRef = dispatchRefArg || tag;
const WORKFLOW_PATH = ".github/workflows/release.yml";
if (doDispatch) {
  // The tree the tag will name. The tag does not exist yet (step 2 creates it at the merge point of
  // `base`, which by construction carries `base`'s tree), so `base` IS that tree — see the header.
  const shippedRef = base;
  // When the run is dispatched against the tag, the governing definition IS the shipped one; saying
  // so explicitly is the point (the defect was that this was left to a default-branch semantic).
  const effectiveRef = dispatchRef === tag ? base : dispatchRef;
  const effectiveLabel = dispatchRef === tag
    ? `${tag} (the release tag; its tree is '${base}' at cut time)`
    : dispatchRef;

  const readWorkflowAt = (ref) => {
    const r = git(root, "show", `${ref}:${WORKFLOW_PATH}`);
    return r.status === 0 ? r.stdout : null;
  };
  // ENUMERATE, never boolean (hard rule 3/3b): "the ref does not resolve" and "the file is absent
  // at that ref" are distinct from "both copies were read and agree", and none of the three may
  // share an output shape with the others.
  if (git(root, "rev-parse", "--verify", "--quiet", `${effectiveRef}^{commit}`).status !== 0) {
    fail(
      "release-cut-dispatch-ref-unresolvable",
      `'--dispatch-ref ${dispatchRef}' does not resolve to a commit in ${root}, so 'which release.yml will govern the run?' cannot be answered; refusing to dispatch against a ref this command cannot read (硬规则 3b: 读不懂 ≠ 合格)`,
      2,
    );
  }
  const effectiveText = readWorkflowAt(effectiveRef);
  const shippedText = readWorkflowAt(shippedRef);
  if (effectiveText === null || shippedText === null) {
    fail(
      "release-cut-workflow-definition-unreadable",
      `'${WORKFLOW_PATH}' could not be read at ${effectiveText === null ? `--dispatch-ref ${effectiveRef}` : `'${shippedRef}'`} in ${root}; the governing definition is unknown, and "unknown" must not read as "unchanged" (硬规则 3b)`,
      2,
    );
  }
  const drifted = effectiveText !== shippedText;
  const numstat = drifted
    ? git(root, "diff", "--numstat", shippedRef, effectiveRef, "--", WORKFLOW_PATH).stdout.trim()
    : "";
  const diffstat = drifted
    ? (numstat || `${WORKFLOW_PATH} differs (numstat unreadable)`)
    : `0 insertions / 0 deletions (identical to '${shippedRef}')`;
  // P2 — MAKE IT VISIBLE. This line is the whole point: the release cutter can read, before
  // anything is created, which definition will judge the run and how far it is from the artifact.
  process.stdout.write(
    `preflight: the run will be governed by '${WORKFLOW_PATH}' at ${effectiveLabel}; vs '${shippedRef}': ${diffstat}\n`,
  );
  if (drifted && !allowWorkflowDrift) {
    fail(
      "release-cut-workflow-definition-drift",
      `the release.yml that would govern this run (at '--dispatch-ref ${dispatchRef}') DIFFERS from the one in the tree the tag names ('${shippedRef}') — ${diffstat}\n` +
        `    ⇒ the run would be judged by a definition the released artifact does not carry. Fix '${dispatchRef}', dispatch the tag itself (--dispatch-ref ${tag}), or pass --allow-workflow-drift to proceed deliberately`,
      2,
    );
  }
}

// ── preflight ⑥: the shipped-set SIZE CEILING, measured on the tree `--base` names ──────────────
//
// THE DEFECT THIS CLOSES (measured twice, 2026-10-16 and 2026-10-20): the artifact's size ceiling
// (`plugin/shipped-set-baseline.json` `shipped`, enforced by
// `plugin/scripts/verify-plugin-channel-assertions.ts`'s `shipped-set-clean`) ran ONLY in
// release.yml's `verify-plugin-channel` — step 13, i.e. AFTER the tag was pushed and the run
// dispatched. So a cut that could never pass was discovered at the one moment it could no longer be
// repaired: release.yml checks out `inputs.tag`, and the ceiling is read from THAT tree, so no later
// commit on `develop` changes the verdict for an already-pushed tag. Two consecutive releases
// (v0.20.0, v0.21.0) died on the same line — `files 287 > ceiling 286` — and v0.20.0 was followed by
// four days of a tag with no GitHub Release. The number was knowable BEFORE the tag existed; nothing
// asked.
//
// WHY IT IS BUILT HERE AND NOT READ FROM CI: the question is "what will release.yml's build produce
// from THIS tree?", and the only complete source for that is the same mechanism release.yml uses —
// `plugin/scripts/publish-dist-branch.sh` (⛔ not a second implementation: the probe must reproduce
// the gate it predicts, or the reading is a proxy that drifts from the fact — 硬规则 4b). Measured
// 2026-10-21: the whole build takes ~6 s, so paying it before an irreversible push is cheap.
//
// ⛔ WHY THE PROBE CHECKS OUT A RELEASE-SHAPED BRANCH (a subtlety that silently changes the answer):
// `publish-dist-branch.sh`'s build chain is `build-plugin-dist --rewrite && stamp-version && … &&
// {prune unreachable .sh}`. `resolve-version.ts --mode build` answers NOT-EVALUATED (exit 3) on a
// DETACHED head carrying no version tag, and because the chain is an `&&` list, bash's errexit does
// NOT fire there — the rest of the line is simply SKIPPED. Measured 2026-10-21: building the same
// tree from a detached worktree skipped the `.sh` prune and the bundle-version gate and produced
// 306 files / 16594 .sh lines, while the three-character-different release-shaped checkout produced
// 287 / 7345 — the two readings that matter (files grew by exactly the 19 `.sh` the prune removes).
// So the probe puts the base commit on a throwaway release-shaped branch (the prefix
// `resolve-version.ts` recognises, and the shape the real cut is about to create) and builds there.
//
// ⛔ READ-ONLY ON `--root`: everything happens in a temp linked worktree under the SAME PARENT dir as
// the cut's own worktree (never inside `--root` — an untracked directory there would change
// `git status`, which the caller may be judging), and the finally-block removes the worktree AND
// both scratch branches on the success and the failure path alike (`--dry-run` included: its whole
// contract is that it leaves no ref, worktree or branch behind).
/**
 * Resolve a PRE-BUILT shipped-set artifact offered through the test seam, or `null`.
 *
 * `null` means "build it yourself", and it is the answer for every unverifiable offer: an unreadable
 * provenance file, an artifact built from a different tree, a dev-form build, a missing artifact
 * directory, or an unresolvable `baseRef`. ⛔ None of those is a refusal — a caller that hands in a
 * stale artifact must not turn the cut red; the preflight simply pays for the build, which is the
 * behaviour every caller had before the seam existed.
 *
 * The three things that make the offer verifiable are in the returned provenance, not in the
 * caller's word: `form` (the version stamp's branch shape), `tree` (the content the build consumed)
 * and `publisher` (the mechanism that produced it).
 */
function readInjectedShippedSetArtifact(rootDir, baseRef) {
  const offered = process.env.QUAY_TEST_SHARED_SHIPPED_SET_ARTIFACT;
  if (!offered) return null;
  let provenance;
  try {
    provenance = JSON.parse(fs.readFileSync(path.join(offered, "provenance.json"), "utf8"));
  } catch {
    return null;
  }
  if (!provenance || provenance.form !== "release") return null;
  if (provenance.publisher !== "plugin/scripts/publish-dist-branch.sh") return null;
  if (!fs.existsSync(path.join(offered, "artifact"))) return null;
  const tree = git(rootDir, "rev-parse", "--verify", `${baseRef}^{tree}`);
  if (tree.status !== 0) return null;
  if (tree.stdout.trim() !== provenance.tree) return null;
  return path.join(offered, "artifact");
}

function precheckShippedSetSize(rootDir, baseRef) {
  const unavailable = (reason, detail) => ({ verdict: "unavailable", reason, detail: detail ?? "" });
  let parent;
  try {
    parent = fs.mkdtempSync(path.join(path.dirname(rootDir), "release-cut-shipped-set-"));
  } catch (err) {
    return unavailable("could not create a temp directory beside '--root'", err.message);
  }
  const worktree = path.join(parent, "tree");
  // The tree under test supplies its own carriers — the publisher and the checker are read from the
  // checkout of `--base`, exactly as release.yml reads them from the tagged tree. `--root`'s copies
  // are the same files today; the difference only shows in a fixture or a cross-checkout cut, and
  // there the tree being judged must be the one that supplies the judgment.
  // ⛔ NOT `resolveKernelSibling`: that resolves the CURRENT kernel's own sibling, i.e. the checkout
  // this release-cutter happens to run from; the fact under test is what the BASE tree's mechanisms
  // produce. release-cut is dev-tree-only (it cuts THIS repo's releases; no third-party project runs
  // it), so anchoring on the tree it is judging is the correct behaviour, not the AC-203 defect.
  const publisher = path.join(worktree, "plugin", "scripts", "publish-dist-branch.sh"); // kernel-sibling-dev-tree-only: dev-tree-only — anchors on the BASE tree under test (the tree release.yml will tag), not on a third-party workspace root.
  const checkerPath = path.join(worktree, "plugin", "scripts", "shipped-set-rules.ts"); // kernel-sibling-dev-tree-only: dev-tree-only — same: the base tree supplies the checker, as release.yml reads it from the tagged tree.
  const artifactTar = path.join(parent, "artifact.tar");
  const artifactDir = path.join(parent, "artifact");
  // A release-shaped prefix — see the NOT-EVALUATED note above. Unique per process so two concurrent
  // probes (or a peer's) never delete each other's refs; `publish-dist-branch.sh` deletes any
  // same-named branch before it starts, which is safe only because the name cannot belong to anyone
  // else. The prefix comes from the DECLARED model's ONE derivation (`release-model-check.ts`'s
  // `releaseBranchPrefix`, carried on the `--print-model` seam as `branch_prefix=`), not a literal
  // and ⛔ not a copy of the derivation in this renderer.
  const releasePrefix = releaseModel.branch_prefix;
  const probeBranch = `${releasePrefix}preflight-v${version}-${process.pid}`;
  const artifactBranch = `${releasePrefix}cut-preflight-artifact-${process.pid}`;
  try {
    const added = git(rootDir, "worktree", "add", "-q", "-b", probeBranch, worktree, baseRef);
    if (added.status !== 0) {
      return unavailable(
        `a linked worktree at '${baseRef}' could not be created (is '${baseRef}' checked out elsewhere?)`,
        diagnosticTail(added),
      );
    }
    if (!fs.existsSync(publisher) || !fs.existsSync(checkerPath)) {
      return unavailable(
        `${!fs.existsSync(publisher) ? publisher : checkerPath} does not exist in the tree '${baseRef}' names, so the ceiling cannot be measured there`,
        "",
      );
    }
    // esbuild resolves npm imports by walking up from each bundled file, and a fresh worktree has no
    // node_modules (gitignored) — the same symlink step 1b below performs, for the same reason.
    const rootModules = path.join(rootDir, "node_modules");
    if (fs.existsSync(rootModules)) {
      try {
        fs.symlinkSync(rootModules, path.join(worktree, "node_modules"));
      } catch {
        /* best-effort: the build's own status is the honest reporter if this was needed */
      }
    }
    // ── a PRE-BUILT artifact for THIS base tree, when one is offered ──────────────────────────
    // The shipped-set build is ~23–40 s of this script's own runtime, and a caller that runs the
    // cut many times over the SAME base tree (plugin/test/release-cut.test.mjs runs it 21 times)
    // pays it once per invocation for an identical answer. `QUAY_TEST_SHARED_SHIPPED_SET_ARTIFACT`
    // lets that caller hand in the artifact it already built — but ONLY when the offer is
    // verifiable, and falling back to a real build otherwise:
    //   • the provenance must name the TREE it was built from, and that tree must be exactly
    //     `<baseRef>^{tree}` — a cache keyed by anything coarser (a path, a timestamp, a commit
    //     whose metadata differs) is a proxy that drifts from the fact it stands for (硬规则 4b);
    //   • the form must be `release` — the version stamp writes `X.Y.Z` on a release-shaped branch
    //     and `X.Y.Z-dev` otherwise, so a dev-form artifact would answer a different question;
    //   • the publisher must have been the real one (the entry records it) and must still exist in
    //     the base tree — see the existence check above, which the injected path does not bypass.
    // ⛔ It is NOT a bypass of the gate: the ceiling is still read from the BASE TREE's checker, and
    // the artifact is still a product of `publish-dist-branch.sh`. What it skips is the rebuild.
    const injected = readInjectedShippedSetArtifact(rootDir, baseRef);
    const useInjected = injected !== null;
    if (useInjected) {
      try {
        fs.mkdirSync(artifactDir, { recursive: true });
      } catch (err) {
        return unavailable(`could not create '${artifactDir}'`, err.message);
      }
      const copied = run("cp", ["-a", `${injected}/.`, artifactDir]);
      if (copied.status !== 0) {
        return unavailable("a pre-built shipped-set artifact was offered but could not be copied into the probe", diagnosticTail(copied));
      }
    } else {
      const built = run("bash", [publisher, "--branch", artifactBranch], { cwd: worktree });
      if (built.status !== 0) {
        return unavailable(
          `the canonical publisher (plugin/scripts/publish-dist-branch.sh, run in a worktree at '${baseRef}') exited ${built.status}`,
          diagnosticTail(built),
        );
      }
      // `git archive` of the orphan commit — the ARTIFACT a consumer receives, ⛔ never a copy of the
      // working tree (the assembled tree has its raw .ts stripped and its .sh rewritten in place; the
      // working tree does not). Same extraction release.yml's own step performs.
      const archived = run("git", ["-C", worktree, "archive", "-o", artifactTar, artifactBranch]);
      if (archived.status !== 0) {
        return unavailable(`git archive of '${artifactBranch}' exited ${archived.status}`, diagnosticTail(archived));
      }
      try {
        fs.mkdirSync(artifactDir, { recursive: true });
      } catch (err) {
        return unavailable(`could not create '${artifactDir}'`, err.message);
      }
      const extracted = run("tar", ["-xf", artifactTar, "-C", artifactDir]);
      if (extracted.status !== 0) {
        return unavailable(`extracting the artifact tar exited ${extracted.status}`, diagnosticTail(extracted));
      }
    }
    // `--json` for an ENUMERATED reading (硬规则 3): the exit code alone cannot tell "over the
    // ceiling" from "forbidden content present" from "the baseline could not be read", and a
    // preflight that reports the wrong one names the wrong repair.
    const checked = run(
      "node",
      ["--no-warnings", "--experimental-strip-types", checkerPath, "--check", artifactDir, "--size-ceiling", "--json"],
      { cwd: worktree },
    );
    let reading;
    try {
      reading = JSON.parse(checked.stdout);
    } catch {
      return unavailable(
        `the checker produced no machine-readable reading (exit ${checked.status})`,
        diagnosticTail(checked),
      );
    }
    if (reading === null || typeof reading !== "object" || reading.evaluated !== true) {
      return unavailable(
        `the artifact could not be read by the checker (${(reading && reading.reason) || "no reason given"})`,
        diagnosticTail(checked),
      );
    }
    const size = reading.size;
    if (size === null || typeof size !== "object" || !size.measured || !size.ceiling) {
      return unavailable(
        `the baseline records no clean reading to compare against (${BASELINE_SHIPPED_NOTE})`,
        diagnosticTail(checked),
      );
    }
    const over = Array.isArray(size.over) ? size.over : [];
    if (over.length > 0) return { verdict: "exceeded", measured: size.measured, ceiling: size.ceiling, over };
    return { verdict: "pass", measured: size.measured, ceiling: size.ceiling, over };
  } finally {
    // ⛔ BOTH branches and the worktree go, on every path. A leftover `release/...` branch is not
    // cosmetic: step 2 below creates `release/v<version>`, and a stale probe ref is exactly the kind
    // of residue `--dry-run` promises never to leave.
    git(rootDir, "worktree", "remove", "--force", worktree);
    git(rootDir, "branch", "-D", probeBranch);
    git(rootDir, "branch", "-D", artifactBranch);
    git(rootDir, "worktree", "prune");
    try {
      fs.rmSync(parent, { recursive: true, force: true });
    } catch {
      /* best-effort: a leftover temp dir is reported by the caller's own reading, not hidden here */
    }
  }
}

/** The one sentence both the refusal and the unavailability message use for the missing ceiling. */
const BASELINE_SHIPPED_NOTE =
  "plugin/shipped-set-baseline.json's `shipped` block is what the release gate compares against";

/** `files 287 > ceiling 286 (exceeds by 1); …` — the axes that are over, never a summed verdict. */
function overCeilingText(r) {
  return r.over
    .map((k) => `${k} ${r.measured[k]} > ceiling ${r.ceiling[k]} (exceeds by ${r.measured[k] - r.ceiling[k]})`)
    .join("; ");
}

/** The reading as one line, printed on EVERY outcome (pass, allowed override) — 硬规则 9. */
function ceilingReading(r) {
  return `files ${r.measured.files} / ceiling ${r.ceiling.files} · .sh lines ${r.measured.shLines} / ceiling ${r.ceiling.shLines}`;
}

const shippedSet = precheckShippedSetSize(root, base);
if (shippedSet.verdict === "unavailable") {
  // ⛔ NEVER shares an output shape with the pass arm (硬规则 3b): "could not measure" must not read
  // as "within the ceiling" — and it must not read as "over the ceiling" either, which would name a
  // repair (re-anchor the baseline) that the evidence does not support.
  process.stderr.write(
    `CAUSE=release-cut-shipped-set-precheck-unavailable — the shipped-set size ceiling could not be measured on '${base}', so this cut cannot tell whether release.yml's shipped-set-clean would pass AFTER the tag is pushed; refusing (硬规则 3b: 读不懂 ≠ 合格). Reason: ${shippedSet.reason}${shippedSet.detail ? `\n    build/check output — ${shippedSet.detail}` : ""}\n` +
      `    ⇒ build and check it by hand on '${base}': bash plugin/scripts/publish-dist-branch.sh --branch <scratch> (in a checkout of '${base}' ON A RELEASE-SHAPED BRANCH — a detached head makes the build skip its .sh prune), git archive <scratch>, then node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --check <dir> --size-ceiling\n`,
  );
  process.exit(2);
}
if (shippedSet.verdict === "exceeded") {
  if (!allowShippedSetCeiling) {
    fail(
      "release-cut-shipped-set-ceiling-exceeded",
      `the artifact built from '${base}' exceeds the shipped-set size ceiling: ${overCeilingText(shippedSet)}. ` +
        `release.yml's shipped-set-clean would FAIL on the tag this cut is about to push, and that verdict cannot be repaired afterwards (release.yml reads the ceiling from the tag's own tree). ` +
        `Re-anchor it DELIBERATELY on '${base}' first (a commit — the number is not hand-fit): node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --reanchor <built-artifact-dir> --why "<why>" (record the before/after run output), then re-run this cut. ` +
        `Or pass --allow-shipped-set-ceiling to cut anyway`,
      2,
    );
  }
  process.stdout.write(
    `preflight: shipped-set size ceiling EXCEEDED but ACCEPTED (--allow-shipped-set-ceiling): ${ceilingReading(shippedSet)} — release.yml's shipped-set-clean will FAIL on ${tag}\n`,
  );
} else {
  process.stdout.write(
    `preflight: shipped-set size ceiling: ${ceilingReading(shippedSet)} — within (built from '${base}' by plugin/scripts/publish-dist-branch.sh; source: plugin/shipped-set-baseline.json)\n`,
  );
}

// ── preflight ⑦: the CI reading this cut SAW — RECORDED, ⛔ NEVER A GATE ─────────────────────────
//
// SPEC §4.2 ("切点前置：develop 的上一次 decisive CI 必须是绿") had NO mechanical carrier on this path:
// nothing here read CI at all, so the clause was kept and broken identically (硬规则 9 — an
// unobservable rule is kept or broken the same way). §4.2's own text opened the door to that state —
// "⛔ 在 AC-265 达成之前，本条只能记为『规程已定义、尚不可执行』，**不得**用它去阻塞任何现有流程" — and
// `goals/AC-265-goal.md` is `status: achieved` today, so the exemption has LAPSED. What §4.2 looks
// like once it is mechanically present is this block: a RECORD, not a refusal.
//
// ⛔ WHY IT RECORDS RATHER THAN BLOCKS (a design constraint, not a wording preference):
//   • the deadlock §4.2's exemption existed for has NOT gone away. develop's CI was red for five
//     straight days from 2026-10-10 for PURELY ENVIRONMENTAL reasons. A hard gate here would
//     institutionalise "the environment twitched ⇒ no release, ever" in one line of code — exactly
//     the jam §4.2 names.
//   • 硬规则 12: every precondition is reasonable alone; chained, they are "永远差最后一步".
// So ⛔ NOTHING below calls `fail(...)`: a `failure` reading must not stop the cut. The test pins that
// with a REAL cut that lands its tag while the reading is red (AC5), and the recording itself must not
// be able to stop it either — an unwritable carrier is reported and the cut continues.
//
// The carrier is this feature's OWN file and carries its OWN vocabulary (`ciReading` ∈
// {success, failure, not-evaluated} + `ciNotEvaluatedReason`) — ⛔ it borrows nothing from
// `.quay/release-branch-finish.jsonl`'s `form=` word list, which answers a different question
// (硬规则 8: 编号/命名不得复用).
const CI_RUNS_REL = path.join(".quay", "ci-runs.jsonl");
const CI_PREFLIGHT_RECORD_REL = path.join(".quay", "release-cut-preflight.jsonl");
// The record's own `ts` IS the 「tag 时刻」: the tag is created minutes later, at this same cut, off
// this same `base` — so the reading is anchored to the moment the tag will name. UTC, second
// precision, the format every sibling carrier in `.quay/` uses.
const cutMoment = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * `base`'s last DECISIVE CI run, as an ENUMERATED reading (硬规则 3/3b: "could not read" must never
 * share an output shape with "read it, and it was green").
 *
 * decisive = `conclusion` ∈ {success, failure}. `cancelled` is excluded BY DESIGN, not by oversight:
 * a cancelled run was superseded by a later push and says nothing about whether the branch was green
 * (SPEC §4.2: 40/92 = 43% of develop's runs in its own measured window were cancelled). ⇒ It is
 * recorded as NEITHER green NOR red.
 *
 * `branch` is `--base`, which IS `develop` — its default and §4.2's subject. Reading it off the flag
 * rather than a literal keeps ONE derivation of "the branch this cut leaves from".
 *
 * ⛔ The carrier is NOT in time order: measured 2026-10-15, `.quay/ci-runs.jsonl`'s FIRST line is
 * 2026-09-14 while its LAST is 2026-10-15 (the collector backfills). "The last decisive run" is
 * therefore the MAXIMUM `ts`, never the last readable line.
 */
function readLastDecisiveCi(rootDir, branch) {
  let text;
  try {
    text = fs.readFileSync(path.join(rootDir, CI_RUNS_REL), "utf8");
  } catch (err) {
    return {
      ciReading: "not-evaluated",
      reason: err.code === "ENOENT" ? "carrier-absent" : "carrier-unreadable",
      detail: err.message,
    };
  }
  let onBranch = 0;
  let cancelled = 0;
  let undated = 0;
  let unparseable = 0;
  let last = null;
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    let r;
    try {
      r = JSON.parse(raw);
    } catch {
      unparseable++;
      continue;
    }
    if (r === null || typeof r !== "object") {
      unparseable++;
      continue;
    }
    if (r.branch !== branch) continue;
    if (r.workflow !== "ci.yml" && r.workflow !== "CI") continue;
    onBranch++;
    if (r.conclusion === "cancelled") {
      cancelled++;
      continue;
    }
    if (r.conclusion !== "success" && r.conclusion !== "failure") continue;
    // A decisive row with no usable `ts` cannot be ORDERED, so it cannot be "the last one". It gets
    // its own count rather than being folded into "no decisive run" (硬规则 3b).
    if (typeof r.ts !== "string" || r.ts === "") {
      undated++;
      continue;
    }
    if (last === null || r.ts > last.ts) last = r;
  }
  if (last === null) {
    // Three distinct not-evaluated causes, never one shared "nothing to report" shape: "there is no
    // row for this branch", "every row was cancelled" and "rows existed but none was orderable" name
    // three different repairs.
    const reason =
      onBranch === 0 ? "no-run-for-branch" : cancelled === onBranch ? "all-runs-cancelled" : "no-orderable-decisive-run";
    return { ciReading: "not-evaluated", reason, onBranch, cancelled, undated, unparseable };
  }
  return {
    ciReading: last.conclusion,
    runId: last.runId ?? null,
    runTs: last.ts,
    url: last.url ?? null,
    onBranch,
    cancelled,
    undated,
    unparseable,
  };
}

const ci = readLastDecisiveCi(root, base);
// ONE line per cut preflight. The four run fields live under `run` because they ARE the run's own
// fields; `ciReading` is this carrier's vocabulary and `ts` is this cut's moment.
const ciRecord =
  ci.ciReading === "not-evaluated"
    ? {
        ts: cutMoment,
        stage: "preflight",
        tag,
        branch: base,
        ciReading: "not-evaluated",
        ciNotEvaluatedReason: ci.reason,
        carrier: CI_RUNS_REL,
      }
    : {
        ts: cutMoment,
        stage: "preflight",
        tag,
        branch: base,
        ciReading: ci.ciReading,
        run: { runId: ci.runId, conclusion: ci.ciReading, ts: ci.runTs, url: ci.url },
        carrier: CI_RUNS_REL,
      };

// P2 — MAKE IT VISIBLE. This is the whole payload of §4.2: the cutter sees the reading, and the cut
// carries it afterwards. Printed even under `--dry-run` (where it is not yet recorded), so the
// reading can be inspected BEFORE anything is created.
const ciSummary =
  ci.ciReading === "not-evaluated"
    ? `not-evaluated (${ci.reason}${ci.detail ? ` — ${ci.detail}` : ""})`
    : `${ci.ciReading} — run ${ci.runId === null ? "runId-unreadable" : ci.runId} at ${ci.runTs}${ci.url ? ` ${ci.url}` : ""}`;
process.stdout.write(
  `preflight: '${base}'s last decisive CI run: ${ciSummary} (source: ${CI_RUNS_REL}; decisive = conclusion ∈ {success,failure}, ⛔ 'cancelled' is not a verdict)\n`,
);
process.stdout.write(
  "preflight: ⛔ RECORDED, NOT A GATE — a red reading does NOT block this cut (SPEC §4.2 made visible, not enforced; see the header).\n",
);
if (dryRun) {
  process.stdout.write(
    `preflight: CI reading NOT recorded (--dry-run writes nothing); a real cut appends it to ${CI_PREFLIGHT_RECORD_REL}\n`,
  );
} else {
  const ciRecordAbs = path.join(root, CI_PREFLIGHT_RECORD_REL);
  try {
    fs.mkdirSync(path.dirname(ciRecordAbs), { recursive: true });
    fs.appendFileSync(ciRecordAbs, `${JSON.stringify(ciRecord)}\n`);
    process.stdout.write(`preflight: CI reading recorded to ${ciRecordAbs}\n`);
  } catch (err) {
    // ⛔ The recording is not a gate EITHER: an unwritable carrier must not refuse the cut. But it
    // must not be SILENT — "not recorded" and "recorded" may never share an output (硬规则 3b).
    process.stdout.write(
      `preflight: CI reading NOT RECORDED — '${ciRecordAbs}' is not writable (${err.message}); the cut CONTINUES\n`,
    );
  }
}

// ── the two paths, and the ledger's landing root (asked of the carrier, so there is ONE derivation)
if (!worktree) {
  worktree = path.join(path.dirname(root), `${path.basename(root)}-worktrees`, `release-${tag}`);
}
// Anchored on THIS tool's own directory (`SCRIPT_DIR`), ⛔ never re-derived from a root — the same
// rule `driver-runtime.ts::resolveKernelScriptsDir()` states for a kernel sibling (it resolves to
// `path.dirname(kernelSelfPath())`, and for a plain-ESM renderer that cannot import the `.ts` kernel
// this is its faithful expression). ⛔ `path.join(SCRIPT_ROOT, "plugin", "scripts", …)` is this same
// path in the dev tree and a nonexistent one in every other layout — the exact `target-root` form
// `kernel-sibling-resolution-check.ts` exists to reject (it reported this line).
const finishCarrier = path.join(SCRIPT_DIR, "release-branch-finish.sh");
if (!fs.existsSync(finishCarrier)) {
  fail(
    "release-cut-finish-carrier-missing",
    `'${finishCarrier}' does not exist, so the cut's landing face (merge → tag → delete) has no carrier in the checkout this command ships in`,
    2,
  );
}
// The landing root is asked of the carrier ITSELF (`--trace-path`), so this tool does not carry a
// second copy of the derivation. It is asked with `--root $root`, not `--root $worktree`, because
// the worktree does not exist yet and — by construction — a linked worktree resolves to the SAME
// ledger as the main checkout it was cut from (`--git-common-dir` is one object).
const traceProbe = run("bash", [finishCarrier, "--trace-path", "--root", root]);
let ledgerPath = traceProbe.stdout.trim();
if (!ledgerPath || traceProbe.status !== 0) {
  ledgerPath = "NOT-EVALUATED (release-branch-finish.sh --trace-path failed — the landing root could not be derived)";
}

if (dryRun) {
  const step4 = doPush ? `git -C ${root} push ${remote} ${base} refs/tags/${tag}` : "(skipped: --no-push)";
  const step5 = doDispatch
    ? `gh workflow run release.yml --ref ${dispatchRef} -f tag=${tag}`
        + `   (the governing definition is ${WORKFLOW_PATH} at ${dispatchRef === tag ? `${tag} — the tagged tree, ⛔ NOT the default branch` : dispatchRef})`
    : "(skipped: --no-dispatch)";
  const step7 = doPush ? `git -C ${root} push ${remote} ${base}   (the bump commit)` : "(skipped: --no-push)";
  const plan = [
    "dry-run: preflight PASSED — nothing was created and no ref was touched",
    `  1. create linked worktree '${worktree}' off '${base}' in ${root}`,
    `     (⛔ a LINKED WORKTREE off ${base} — not an independent clone, not a branch switch in the main checkout)`,
    "  1b. link node_modules into it (the bump stage's closure-ratchet re-anchor runs a real quay-init laydown)",
    `  2. create '${branch}' at '${base}'`,
    `  3. bash ${finishCarrier} ${branch} --cut --tag ${tag} --root ${worktree}`,
    `     → merge '${branch}' back into '${base}', tag ${tag} at the merge point, delete '${branch}'`,
    `     → the finish record lands at: ${ledgerPath}`,
    `  4. ${step4}`,
    `  5. ${step5}`,
    `  6. bump VERSION ${version} -> ${nextVersion} on '${base}' in ${worktree} + stamp-version.ts`,
    `  7. ${step7}`,
    `  8. git -C ${root} worktree remove ${worktree}`,
  ];
  process.stdout.write(plan.join("\n") + "\n");
  process.exit(0);
}

// ── step 1: the linked worktree ON `develop` (the landing face requires HEAD == base) ─────────
if (fs.existsSync(worktree)) {
  fail(
    "release-cut-worktree-exists",
    `'${worktree}' already exists; refusing to reuse it (a stale worktree is not a fresh base for a cut)`,
    2,
  );
}
if (git(root, "branch", branch, base).status !== 0) {
  fail(
    "release-cut-branch-create-failed",
    `could not create '${branch}' at '${base}' in ${root} (does it already exist?)`,
    1,
  );
}
if (git(root, "worktree", "add", worktree, base).status !== 0) {
  git(root, "branch", "-D", branch);
  fail(
    "release-cut-worktree-create-failed",
    `could not create the linked worktree at '${worktree}' on '${base}' (is '${base}' checked out in another worktree?); the branch '${branch}' was removed again, nothing was tagged`,
    1,
  );
}

// ── step 1b: PROVISION it (⛔ a bare `git worktree add` is not enough — measured) ──────────────
// `git worktree add` places only TRACKED files, and step 5's closure-ratchet re-anchor runs a REAL
// `quay-init --all --loop --manager` laydown, which needs esbuild/node from node_modules. Measured
// on a bare worktree off `develop` (2026-09-24): without node_modules the laydown exits non-zero and
// the ratchet reports NOT-EVALUATED ("unwritten: tasks goals .gitignore .claude/…", i.e. "cannot
// re-anchor without a measurement"); with a node_modules link — and nothing else — it PASSES and
// re-measures exactly the committed 3 files / 1022 bytes. So the gitignored carriers that
// `scripts/worktree-include.sh` copies (.quay/config.yml, the plugin/vendor dist bundles) are NOT
// needed for this stage, and calling it here would make the cut depend on the source checkout having
// built artifacts it does not need. ⛔ Never `npm install` per release worktree: the main checkout's
// installed deps are shared by symlink, exactly as plugin/scripts/dispatch-worktree-setup.sh step 1
// does (that script is the canonical provisioner but is TASK-branch-specific by design — it refuses
// a worktree whose branch is not `task/*`, and this one carries `$base`).
const rootModules = path.join(root, "node_modules");
const wtModules = path.join(worktree, "node_modules");
if (fs.existsSync(rootModules) && !fs.existsSync(wtModules)) {
  try {
    fs.symlinkSync(rootModules, wtModules);
  } catch {
    /* best-effort: the bump stage's own CAUSE= is the honest reporter if this was needed */
  }
}

// ── step 2: the cut's landing face, in ONE invocation (merge → tag → delete) ──────────────────
const finish = run("bash", [finishCarrier, branch, "--cut", "--tag", tag, "--root", worktree], {
  stdio: ["ignore", "inherit", "inherit"],
});
if (finish.status !== 0) {
  fail(
    "release-cut-finish-step-failed",
    `the landing face (merge '${branch}' into '${base}' → tag ${tag} → delete) failed; the linked worktree at '${worktree}' is LEFT IN PLACE for inspection (⛔ it is not removed for you), and the branch/tag state is whatever the step reported above`,
    1,
  );
}

// ── step 3: push the tag and develop ──────────────────────────────────────────────────────────
if (doPush) {
  if (git(root, "push", remote, base, `refs/tags/${tag}`).status !== 0) {
    fail(
      "release-cut-push-failed",
      `the cut landed locally (tag ${tag} exists, '${branch}' is deleted) but pushing '${base}' + ${tag} to '${remote}' failed; re-run the push by hand — ⛔ do NOT re-run this command, it would refuse on the existing tag`,
      1,
    );
  }
}

// ── step 4: dispatch release.yml on the tag, and echo the run URL ─────────────────────────────
if (doDispatch) {
  // ⛔ `ignore` is KEPT here, and it is the only all-ignore left in this file: this is a pure
  // EXISTENCE probe whose whole signal is the exit status. `command -v` writes the resolved path to
  // stdout and NOTHING to stderr on failure, so there is no diagnostic to fold in — the CAUSE
  // below already states the fact the probe measured ("'gh' is not on PATH"). Contrast the three
  // sites further down, where a FAILED command has its own reason to report.
  if (run("bash", ["-c", "command -v gh"], { stdio: ["ignore", "ignore", "ignore"] }).status !== 0) {
    fail(
      "release-cut-dispatch-unavailable",
      `'gh' is not on PATH, so release.yml was NOT dispatched; the cut itself is complete (tag ${tag} pushed). Dispatch by hand: gh workflow run release.yml --ref ${dispatchRef} -f tag=${tag}`,
      1,
    );
  }
  // ⛔ `--ref` is NOT optional here: without it `gh` runs the workflow file on the repository's
  // DEFAULT BRANCH, i.e. the PREVIOUS release's definition (see the header's `--ref` block).
  const dispatched = run("gh", ["workflow", "run", "release.yml", "--ref", dispatchRef, "-f", `tag=${tag}`], { stdio: ["ignore", "pipe", "pipe"] });
  if (dispatched.status !== 0) {
    fail(
      "release-cut-dispatch-failed",
      `'gh workflow run release.yml --ref ${dispatchRef} -f tag=${tag}' failed (gh exited ${dispatched.status}); the cut itself is complete. Dispatch by hand and record the run id. gh's own reason — ${diagnosticTail(dispatched)}`,
      1,
    );
  }
  // The run URL is an OUT-OF-BAND result (runner / billing problems are not this command's to
  // judge — see the task's DoD): echo it, and never turn a missing URL into a failed cut.
  run("bash", ["-c", "sleep 2"]);
  const listed = run("gh", ["run", "list", "--workflow", "release.yml", "--limit", "1", "--json", "url", "--jq", ".[0].url"]);
  const runUrl = listed.status === 0 ? listed.stdout.trim() : "";
  process.stdout.write(
    runUrl
      ? `dispatched: ${runUrl}\n`
      : `dispatched: release.yml on ${tag} (run URL not readable yet — gh run list returned nothing; check 'gh run list --workflow release.yml')\n`,
  );
}

// ── step 5: bump VERSION on develop to the NEXT version (+ stamp) ───────────────────────────────
// The bump is a commit ON `develop` with the next version, so the rolling channels advertise a
// version that does not exist yet rather than one that does (§4.3 选项 ii / §12).
// ⛔ The closure-ratchet re-anchor this step used to perform is GONE with the ratchet itself
// (gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch) — there is no committed
// baseline left to go stale when the bump changes plugin/.claude-plugin/plugin.json.
// `stamp-version.ts` lives in the REPO TREE's `scripts/` — outside `plugin/`, never shipped, and run
// as raw `.ts` — which is why a release cut is a DEV-TREE-ONLY operation by construction.
const stamper = path.join(SCRIPT_ROOT, "scripts", "stamp-version.ts");
if (!fs.existsSync(stamper)) {
  fail(
    "release-cut-bump-tooling-missing",
    `'${stamper}' is missing from ${root}, so the next-version bump cannot be performed; the cut itself is complete (tag ${tag}). Bump by hand: write VERSION=${nextVersion}, run scripts/stamp-version.ts, and commit on ${base}`,
    1,
  );
}
try {
  fs.writeFileSync(path.join(worktree, "VERSION"), `${nextVersion}\n`);
} catch (err) {
  fail("release-cut-bump-write-failed", `could not write VERSION=${nextVersion} in '${worktree}': ${err.message}`, 1);
}
const stamped = run("node", ["--experimental-strip-types", stamper, "--root", worktree], { stdio: ["ignore", "pipe", "pipe"] });
if (stamped.status !== 0) {
  fail(
    "release-cut-bump-stamp-failed",
    `scripts/stamp-version.ts failed against '${worktree}' (exited ${stamped.status}); the cut itself is complete (tag ${tag}), but the next-version bump did NOT land — 'develop' still advertises ${version}. stamp-version's own reason — ${diagnosticTail(stamped)}`,
    1,
  );
}
const added = git(worktree, "add", "-A");
const committed = added.status === 0
  ? git(worktree, "commit", "-q", "-m", `release: bump version to ${nextVersion} after ${tag} (SPEC §12: VERSION + stamp)`)
  : { status: 1 };
if (committed.status !== 0) {
  fail(
    "release-cut-bump-commit-failed",
    `could not commit the next-version bump in '${worktree}' (tree left dirty there; the cut itself is complete: tag ${tag})`,
    1,
  );
}
if (doPush && git(root, "push", remote, base).status !== 0) {
  fail(
    "release-cut-bump-push-failed",
    `the next-version bump is committed locally on '${base}' but pushing it to '${remote}' failed; push by hand (the tag ${tag} is already pushed)`,
    1,
  );
}

// ── step 6: remove the worktree this command created (⛔ only its own) ────────────────────────
if (git(root, "worktree", "remove", worktree).status !== 0) {
  fail(
    "release-cut-worktree-remove-failed",
    `the cut is COMPLETE, but the worktree at '${worktree}' could not be removed (is something still dirty there?); remove it by hand with 'git -C ${root} worktree remove ${worktree}'`,
    1,
  );
}

process.stdout.write(
  `cut: ${tag} landed on '${base}' (merge point tagged, '${branch}' deleted), released via release.yml, and '${base}' now carries ${nextVersion}\n`,
);
process.exit(0);

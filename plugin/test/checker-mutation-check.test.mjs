// @test-group engine
// checker-mutation-check.test.mjs — tasks/gap-checkers-have-never-been-shown-to-fail (AC1-AC7):
// mutation-testing the CHECKERS themselves. The manifest (which checkers are registered) is
// parsed from scripts/test.sh's run_static_checks + CI workflows, never hand-written (AC1);
// every registered checker must have a mutation case where a deliberately injected defect makes
// it go RED and restoring makes it GREEN (AC2); mutations_that_stayed_green must be 0 (AC3);
// breaking the mechanism itself must fail the gate (AC4); the two real failures of the day —
// the rename negative control with a zero-dependency probe (#6) and /live only testing the
// data-missing direction (#10) — are pinned as regressions (AC5).
//
// Run:
//   node --test plugin/test/checker-mutation-check.test.mjs
//   scripts/test.sh plugin/test/checker-mutation-check.test.mjs

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const SCRIPT = path.join(REPO_ROOT, "plugin/scripts/checker-mutation-check.sh");
// The implementation the thin `checker-mutation-check.sh` entry execs (gap-arch-tsify-checker-mutation-
// check-sh, SPEC-architecture-consolidation §5 Phase 5.2): the program moved here, so the code-level
// negative controls below mutate THIS file while still driving the shipped `.sh` entry everywhere else.
const TS_SCRIPT = path.join(REPO_ROOT, "plugin/scripts/checker-mutation-check.ts");
const CASES_DIR = path.join(REPO_ROOT, "plugin/scripts/checker-mutation-cases");


// ── helpers ───────────────────────────────────────────────────────────────────────────────────────

const tmpDirs = [];

after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function runScript(args, opts = {}) {
  return spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", ...opts });
}

function runJson(args, opts = {}) {
  const r = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", ...opts });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch (e) {
    assert.fail(`expected JSON stdout for ${args.join(" ")}; got: ${JSON.stringify(r.stdout)} stderr: ${r.stderr}`);
  }
  return { ...r, json };
}

// One full mutation run, shared across the tests that need it (AC3/AC5) — a single ~11s run,
// not one per assertion.
let runReportCache = null;
function runReport() {
  if (!runReportCache) runReportCache = runJson(["--run", "--json"]);
  return runReportCache;
}

function manifestJson() {
  return runJson(["--list", "--json"]);
}

// ── AC1: the manifest is parsed from run_static_checks + CI, never hand-written ───────────────────

test("AC1: manifest includes every run_static_checks checker (parsed, not hand-written)", () => {
  const r = manifestJson();
  const names = r.json.checkers.map((c) => c.name);
  for (const c of [
    "it0-split-or-commit-check",
    "test-framework-policy-check",
    "test-isolation-check",
    "task-contract-check",
    "task-ac-carryover-check",
    "checker-mutation-check",
  ]) {
    assert.ok(names.includes(c), `run_static_checks checker ${c} must be in the manifest`);
  }
});

test("AC1: manifest includes every CI-wired checker", () => {
  const r = manifestJson();
  const names = r.json.checkers.map((c) => c.name);
  for (const c of ["test-coverage-check", "version-consistency-check", "delivery-manifest-check"]) {
    assert.ok(names.includes(c), `CI checker ${c} must be in the manifest`);
  }
  for (const c of r.json.checkers) {
    assert.ok(c.source.includes("run_static_checks") || c.source.includes("ci"), `checker ${c.name} must carry a parsed source`);
  }
});

test("AC1 negative control: a fake checker added to run_static_checks appears in the manifest", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmc-ac1-"));
  tmpDirs.push(tmp);
  // run_static_checks now lives in plugin/scripts/runner-static-gate.ts (gap-ac128-hub-split-harness-concerns)
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/runner-static-gate.ts"), "utf8");
  const fake = '  echo "== fake checker (negative control) =="\n  bash "${repo_root}/plugin/scripts/fake-negative-control.sh" "${repo_root}"\n';
  const anchor = '  echo "== split-or-commit whole-store check';
  const idx = src.indexOf(anchor);
  assert.ok(idx >= 0, "anchor line must exist in runner-static-gate.ts");
  fs.mkdirSync(path.join(tmp, "plugin/scripts"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "plugin/scripts/runner-static-gate.ts"), src.slice(0, idx) + fake + src.slice(idx));
  fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, "scripts/test.sh"), path.join(tmp, "scripts/test.sh"));
  fs.mkdirSync(path.join(tmp, ".github/workflows"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, ".github/workflows/ci.yml"), path.join(tmp, ".github/workflows/ci.yml"));
  fs.mkdirSync(path.join(tmp, "plugin/scripts/checker-mutation-cases"), { recursive: true });
  fs.cpSync(CASES_DIR, path.join(tmp, "plugin/scripts/checker-mutation-cases"), { recursive: true });

  const r = runJson(["--repo-root", tmp, "--list", "--json"]);
  const names = r.json.checkers.map((c) => c.name);
  assert.ok(names.includes("fake-negative-control"), "a checker added to run_static_checks MUST appear (AC1b: no hand-written list)");
  assert.ok(names.includes("it0-split-or-commit-check"), "existing checkers must still be present");
});

// ── AC2: every registered checker has a mutation case ─────────────────────────────────────────────

test("AC2: every registered checker has a mutation case (checkers_with_mutation === checkers_total)", () => {
  const r = manifestJson();
  assert.equal(r.json.checkers_with_mutation, r.json.checkers_total);
  assert.deepEqual(r.json.uncovered, []);
});

// ── AC3: mutations_that_stayed_green is 0 ─────────────────────────────────────────────────────────

test("AC3: mutations_that_stayed_green is 0 (no checker stays green under its injected defect)", () => {
  const r = runReport();
  assert.equal(r.json.mutations_that_stayed_green, 0,
    `injected defects that failed to redden their checker: ${JSON.stringify(r.json.stayed_green)}`);
  assert.equal(r.json.mutations_that_always_red, 0,
    `checkers that stayed red after restore: ${JSON.stringify(r.json.always_red)}`);
  assert.equal(r.json.errors, 0);
  // Relationship, not snapshot: every registered checker with a mutation case runs once, plus the
  // 2 regression cases. The hardcoded 11 was stale the moment a checker was added to
  // run_static_checks (9 → 12); the count must track the parsed manifest (gap-scoped-runs-pay-full-
  // static-check-overhead surfaced this — the tier's annotations live in the same function body).
  assert.equal(
    Object.keys(r.json.results).length,
    r.json.checkers_total + 2,
    `every registered checker (${r.json.checkers_total}) + 2 regression cases must have a result`,
  );
});

// ── EXIT-CODE VOCABULARY: "could not evaluate" is 3, never the caller's 2 ────────────────────────
// gap-checker-mutation-exit-code-vocabulary. The harness vocabulary is pinned by
// plugin/scripts/checker-cost-lib.sh (0 = PASS, 1 = RED, 2 = usage/env, 3 = NOT-EVALUATED), and
// `run_checker` maps 3 to `STATIC_CHECK_NOT_EVALUATED` (not fail-closed) while 1/2 reach
// `STATIC_CHECK_FAILED`. These cases drive the SHIPPED `.sh` entry through `run_checker` — the
// production path — so an exit-code drift is caught where it actually hurts.

/** A minimal repo root the mutation tool can parse: a registry + one case file per supplied verdict. */
function makeVocabularyRoot(cases) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmc-vocab-"));
  tmpDirs.push(tmp);
  const dir = path.join(tmp, "plugin/scripts/checker-mutation-cases");
  fs.mkdirSync(dir, { recursive: true });
  const names = Object.keys(cases);
  const body = names.map((n) => `  run_checker "${n}" bash "\${repo_root}/plugin/scripts/${n}.sh" --check`).join("\n");
  fs.writeFileSync(
    path.join(tmp, "plugin/scripts/runner-static-gate.ts"),
    `#!/usr/bin/env bash\nrun_static_checks() {\n${body}\n}\n`,
  );
  for (const [name, contents] of Object.entries(cases)) fs.writeFileSync(path.join(dir, `${name}.sh`), contents);
  // The two AC5 regression cases are ALWAYS added to a full run's judged set (they need only a case
  // FILE, not a registration). Without them `uncovered` is non-empty — a violation, exit 1 — which
  // would mask the value each fixture is meant to pin.
  for (const reg of ["regression-rename-negative-control-probe", "regression-live-telemetry-empty-activity"]) {
    fs.writeFileSync(path.join(dir, `${reg}.sh`), "#!/usr/bin/env bash\nexit 0\n");
  }
  return tmp;
}

/** Drive the shipped entry through run_checker exactly as runner-static-gate.ts does. */
function runCheckerThroughHarness(name, repoRoot) {
  const costFile = path.join(repoRoot, "checker-cost.jsonl");
  const script = [
    "set -euo pipefail",
    `source "${path.join(REPO_ROOT, "plugin/scripts/checker-cost-lib.sh")}"`,
    `run_checker "${name}" bash "${SCRIPT}" --repo-root "${repoRoot}" --check`,
  ].join("\n");
  return spawnSync("bash", ["-c", script], {
    encoding: "utf8",
    env: { ...process.env, CHECKER_COST_FILE: costFile, CHECKER_COST_N: "1" },
  });
}

test("vocabulary: a case file that cannot be evaluated exits 3 ⇒ STATIC_CHECK_NOT_EVALUATED (not exit 2/RED)", () => {
  const root = makeVocabularyRoot({
    "fake-pass": "#!/usr/bin/env bash\nexit 0\n",
    "fake-malformed": '#!/usr/bin/env bash\n# the `if` never closes\nif [ "$1" = "x" ; then\n  echo hello\n',
  });
  // The raw entry: the tool's own vocabulary — 3, not 2 (the caller's usage/env code), not 0.
  const raw = runScript(["--repo-root", root, "--check"]);
  assert.equal(raw.status, 3, `a not-evaluated case must exit 3 (got ${raw.status}); stderr: ${raw.stderr}`);
  // Through the harness: 3 is the THIRD state — surfaced, never fail-closed.
  const h = runCheckerThroughHarness("fake-mutation-check", root);
  assert.equal(h.status, 0, `run_checker must NOT fail closed on NOT-EVALUATED (got ${h.status}); stderr: ${h.stderr}`);
  assert.match(h.stderr, /STATIC_CHECK_NOT_EVALUATED: fake-mutation-check/, "the third state must be surfaced by name");
  assert.doesNotMatch(h.stderr, /STATIC_CHECK_FAILED/, "a case that could not be evaluated is NOT a RED");
});

test("vocabulary negative control: a stayed-green case still exits 1 ⇒ STATIC_CHECK_FAILED exit=1", () => {
  const root = makeVocabularyRoot({
    "fake-pass": "#!/usr/bin/env bash\nexit 0\n",
    "fake-stayed-green": "#!/usr/bin/env bash\nexit 3\n",
  });
  const raw = runScript(["--repo-root", root, "--check"]);
  assert.equal(raw.status, 1, "a stayed-green case is a VIOLATION (exit 1)");
  const h = runCheckerThroughHarness("fake-mutation-check", root);
  assert.equal(h.status, 1, "run_checker must propagate the RED");
  assert.match(h.stderr, /STATIC_CHECK_FAILED: fake-mutation-check exit=1/, "the RED keeps its fail-closed machine line");
  assert.doesNotMatch(h.stderr, /STATIC_CHECK_NOT_EVALUATED/, "a violation is not the third state");
});

test("vocabulary negative control: an unregistered --only name still exits 2 (caller usage error, unchanged)", () => {
  const root = makeVocabularyRoot({ "fake-pass": "#!/usr/bin/env bash\nexit 0\n" });
  const r = runScript(["--repo-root", root, "--check", "--only", "no-such-checker"]);
  assert.equal(r.status, 2, `the caller's usage error keeps exit 2 (got ${r.status})`);
  assert.match(r.stderr, /--only names an unregistered checker: no-such-checker/);
  assert.doesNotMatch(r.stderr, /STATIC_CHECK_NOT_EVALUATED/, "a usage error must not be reported as the third state");
});

// ── AC4: meta-mutation — breaking the mechanism itself must fail ──────────────────────────────────

test("AC4: --meta-inject breakages fail the gate (mechanism mutates itself)", () => {
  for (const mode of ["empty-manifest", "skip-cases", "invert-red"]) {
    const r = spawnSync("bash", [SCRIPT, "--repo-root", REPO_ROOT, "--check", "--meta-inject", mode], { encoding: "utf8" });
    assert.notEqual(r.status, 0, `--meta-inject ${mode} must fail the gate (status was ${r.status})`);
  }
});

test("AC4: a code-level break of the parser fails the gate (mutated copy of the implementation)", () => {
  // The judged object moved with the rewrite (gap-arch-tsify-checker-mutation-check-sh): the parser
  // body used to live in this `.sh`, and it now lives in plugin/scripts/checker-mutation-check.ts —
  // same negative control, same assertion, pointed at the file that actually holds the parser.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmc-ac4-"));
  tmpDirs.push(tmp);
  // A SHADOW of plugin/scripts (every sibling symlinked) so the mutated copy still resolves its own
  // imports (`./gate-script-base.ts`) while the real tree stays untouched — a copy dropped in /tmp
  // would fail to import and the gate would fail for the wrong reason (a vacuous green).
  const shadowScripts = path.join(tmp, "plugin", "scripts");
  fs.mkdirSync(shadowScripts, { recursive: true });
  for (const f of fs.readdirSync(path.join(REPO_ROOT, "plugin", "scripts"))) {
    fs.symlinkSync(path.join(REPO_ROOT, "plugin", "scripts", f), path.join(shadowScripts, f));
  }
  const broken = path.join(shadowScripts, "checker-mutation-check.ts");
  fs.rmSync(broken);
  let src = fs.readFileSync(TS_SCRIPT, "utf8");
  const anchor = "checkers: sortUnique([...runStatic, ...ci])";
  assert.ok(src.includes(anchor), `parser body must be present for the mutation to be meaningful (${anchor})`);
  src = src.replace(anchor, "checkers: []");
  fs.writeFileSync(broken, src);
  const r = spawnSync("node", ["--no-warnings", "--experimental-strip-types", broken, "--repo-root", REPO_ROOT, "--check"], {
    encoding: "utf8",
  });
  assert.notEqual(r.status, 0, "a mechanism whose parser returns no checkers must fail the gate");
  assert.match(r.stderr, /manifest is EMPTY/, "the failure must be the EMPTY-manifest path, not an import error");
});

// ── AC5 #6: the rename negative control — a probe that cannot fail is exactly what L_S catches ───

test("AC5 #6: the runnable rename-negative-control regression case passes (quay-dependent probe)", () => {
  const r = runReport();
  assert.equal(r.json.results["regression-rename-negative-control-probe"], "pass",
    "the quay-dependent probe must go RED under the rename and GREEN on restore");
});

test("AC5 #6: a zero-dependency probe under the same defect is FLAGGED as stayed-green (the #6 bug shape)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmc-ac6-"));
  tmpDirs.push(tmp);
  // Two fake checkers wired into run_static_checks: one whose probe depends on quay, one whose
  // probe is zero-dependency (always exits 0, like resource-gate.sh was in the real #6).
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/runner-static-gate.ts"), "utf8");
  const fake = [
    '  bash "${repo_root}/plugin/scripts/fake-zerodep-check.sh" "${repo_root}"',
    '  bash "${repo_root}/plugin/scripts/fake-quaydep-check.sh" "${repo_root}"',
  ].map((l) => `  ${l}\n`).join("");
  const anchor = '  echo "== split-or-commit whole-store check';
  const idx = src.indexOf(anchor);
  assert.ok(idx >= 0);
  fs.mkdirSync(path.join(tmp, "plugin/scripts"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "plugin/scripts/runner-static-gate.ts"), src.slice(0, idx) + fake + src.slice(idx));
  fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, "scripts/test.sh"), path.join(tmp, "scripts/test.sh"));
  fs.mkdirSync(path.join(tmp, ".github/workflows"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, ".github/workflows/ci.yml"), path.join(tmp, ".github/workflows/ci.yml"));
  fs.mkdirSync(path.join(tmp, "plugin/scripts/checker-mutation-cases"), { recursive: true });

  // The ZERO-dependency case: probe always exits 0, so the injected defect is never seen.
  fs.writeFileSync(path.join(tmp, "plugin/scripts/checker-mutation-cases/fake-zerodep-check.sh"), `#!/usr/bin/env bash
set -u
name="fake-zerodep-check"
workdir="\${1:?}"
mkdir -p "\${workdir}/packages/quay"
printf '{"name":"quay"}\\n' > "\${workdir}/packages/quay/package.json"
# ZERO-dependency probe: never looks at the tree, always exits 0 (the #6 bug shape).
probe() { true; }
probe; [ $? -eq 0 ] || exit 4
mv "\${workdir}/packages/quay" "\${workdir}/packages/quay.moved"
if probe; then
  echo "STAYED-GREEN — the zero-dependency probe cannot fail under the defect (the #6 bug shape)"
  exit 3
fi
exit 4
`);
  // The quay-dependent case: probe greps the marker; the rename MUST redden it.
  fs.writeFileSync(path.join(tmp, "plugin/scripts/checker-mutation-cases/fake-quaydep-check.sh"), `#!/usr/bin/env bash
set -u
name="fake-quaydep-check"
workdir="\${1:?}"
mkdir -p "\${workdir}/packages/quay"
printf '{"name":"quay"}\\n' > "\${workdir}/packages/quay/package.json"
probe() { [ -f "$1/packages/quay/package.json" ] && grep -q '"name".*quay' "$1/packages/quay/package.json"; }
probe "\${workdir}" || exit 4
mv "\${workdir}/packages/quay" "\${workdir}/packages/quay.moved"
if probe "\${workdir}"; then exit 3; fi
mv "\${workdir}/packages/quay.moved" "\${workdir}/packages/quay"
probe "\${workdir}" || exit 4
exit 0
`);

  const r = runJson(["--repo-root", tmp, "--run", "--json"]);
  assert.equal(r.json.results["fake-zerodep-check"], "stayed-green",
    "a zero-dependency probe that cannot fail under the defect must be reported STAYED-GREEN");
  assert.equal(r.json.results["fake-quaydep-check"], "pass",
    "a quay-dependent probe must catch the injected defect (the #6 fix direction)");
  assert.ok(r.json.stayed_green.includes("fake-zerodep-check"),
    "the stayed-green list must name the zero-dependency checker");
  assert.ok(r.json.mutations_that_stayed_green >= 1,
    "the framework must count the zero-dependency probe as a mutation that stayed green");
});

// ── AC5 #10: /live — the activity-present-but-telemetry-empty direction must be covered ──────────

test("AC5 #10: decideLiveState covers activity-present + telemetry-empty ⇒ running-unwired", async () => {
  const { decideLiveState } = await import(path.join(REPO_ROOT, "packages/quay/src/observation.ts"));
  const act = { recentCommits: 2, tickLogFresh: true, tickLogAgeMinutes: 5, anyRecentActivity: true };
  const r = decideLiveState(act);
  assert.equal(r.state, "running-unwired",
    "activity present but telemetry empty must be running-unwired — returning not-running is the #10 hole");
  // The previously-missing direction is also a runnable case in the framework.
  const rr = runReport();
  assert.equal(rr.json.results["regression-live-telemetry-empty-activity"], "pass");
});

// ── AC7: node:test + @test-group engine ───────────────────────────────────────────────────────

test("AC7: this file declares @test-group engine and imports node:test", () => {
  const src = fs.readFileSync(__filename, "utf8");
  assert.match(src, /\/\/ @test-group engine/);
  assert.match(src, /import \{[^}]*test[^}]*\} from "node:test"/);
});

// ── gap-checker-mutation-fanout-bound: the cap comes from a resource envelope, and the pool obeys it ─
// The defect these pin: `_run_par_max` / `resolvePoolMax` defaulted to `nproc` (128 on the CI
// runner) ⇒ the static phase opened every checker at once, each expanding to a process subtree ⇒
// `fork: retry: Resource temporarily unavailable` + node `Aborted (core dumped)` (run 49217579578).
// The cap is now ONE derivation in checker-cost-lib.sh (--print-concurrency); these tests read it
// and measure the pool against it, and prove the pre-fix arm (nproc) opens MORE cases at once.

const COST_LIB = path.join(REPO_ROOT, "plugin/scripts/checker-cost-lib.sh");

function printConcurrency(args = []) {
  return spawnSync("bash", [COST_LIB, "--print-concurrency", ...args], { encoding: "utf8" });
}

function rowsOf(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const i = line.indexOf("=");
    if (i < 0) continue;
    out.set(line.slice(0, i), line.slice(i + 1));
  }
  return out;
}

test("fanout-bound AC1: --print-concurrency returns a derived cap ≠ nproc, plus the basis reading", () => {
  const r = printConcurrency();
  assert.equal(r.status, 0, `the derivation must be evaluable: ${r.stderr}`);
  const rows = rowsOf(r.stdout);
  const cap = Number(rows.get("_run_par_max"));
  const nproc = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  assert.ok(Number.isInteger(cap) && cap >= 1, `_run_par_max must be a positive integer (got ${rows.get("_run_par_max")})`);
  assert.notEqual(cap, nproc, `the derived cap (${cap}) must NOT be the host processor count (${nproc})`);
  const basis = rows.get("basis") ?? "";
  if (basis === "cgroup-envelope") {
    // The cgroup arm must carry BOTH readings it divides (process + memory envelope).
    assert.ok(rows.has("pids.max") && rows.has("memory.max"), `cgroup arm must print its readings: ${r.stdout}`);
    assert.ok(rows.has("proc_cap") && rows.has("mem_cap"), `cgroup arm must print both candidate caps: ${r.stdout}`);
  } else if (basis.startsWith("host-share:")) {
    assert.ok(rows.has("nproc"), `host-share arm must print the host reading it divides: ${r.stdout}`);
    assert.ok(rows.has("host_share"), `host-share arm must print the declaration it read: ${r.stdout}`);
  } else if (basis.startsWith("env:")) {
    assert.ok(rows.has("STATIC_CHECK_CONCURRENCY"), `env arm must print the declared cap: ${r.stdout}`);
  } else {
    assert.fail(`unknown/unreported basis: ${JSON.stringify(basis)} (输出: ${r.stdout})`);
  }
});

test("fanout-bound: the case pool reads the SAME cap as the bash pool (one derivation, no second copy)", async () => {
  const { derivePoolMaxFromAuthority } = await import(path.join(REPO_ROOT, "plugin/scripts/checker-mutation-check.ts"));
  const exported = printConcurrency(["--value"]).stdout.trim();
  assert.match(exported, /^[0-9]+$/, `the authority must yield a bare integer (got ${JSON.stringify(exported)})`);
  assert.equal(String(derivePoolMaxFromAuthority()), exported,
    "checker-mutation-check.ts must consume checker-cost-lib.sh's number, never derive its own");
});

/** Peak overlap of the intervals each case reported, in ns timestamps (S start / E end). */
function peakOverlap(text) {
  const events = [];
  for (const line of text.split("\n")) {
    const m = /^([SE]) (\d+)$/.exec(line.trim());
    if (m) events.push({ kind: m[1], ts: Number(m[2]) });
  }
  // End-before-start on ties: a case finishing at the same instant another starts is not overlap.
  events.sort((a, b) => a.ts - b.ts || (a.kind === "E" ? -1 : 1));
  let active = 0;
  let peak = 0;
  for (const e of events) {
    active += e.kind === "S" ? 1 : -1;
    if (active > peak) peak = active;
  }
  return peak;
}

/** Run the REAL case pool over 89 `sleep 1` fixture cases at an explicit cap; return peak overlap. */
async function measurePoolPeak(cap, tmp) {
  const names = Array.from({ length: 89 }, (_, i) => `fanout-fixture-${String(i).padStart(3, "0")}`);
  const casesDir = path.join(tmp, "plugin", "scripts", "checker-mutation-cases");
  fs.mkdirSync(casesDir, { recursive: true });
  const events = path.join(tmp, `events-${cap}.txt`);
  fs.writeFileSync(events, "");
  for (const n of names) {
    fs.writeFileSync(
      path.join(casesDir, `${n}.sh`),
      `#!/usr/bin/env bash\nset -u\nprintf 'S %s\\n' "$(date +%s%N)" >> ${JSON.stringify(events)}\nsleep 1\nprintf 'E %s\\n' "$(date +%s%N)" >> ${JSON.stringify(events)}\nexit 0\n`,
    );
  }
  const { runCases } = await import(path.join(REPO_ROOT, "plugin/scripts/checker-mutation-check.ts"));
  const ctx = {
    root: tmp,
    casesDir,
    testSh: path.join(tmp, "scripts", "test.sh"),
    staticGate: path.join(tmp, "plugin/scripts/gate.ts"),
    workflowsDir: path.join(tmp, ".github", "workflows"),
  };
  const manifest = { checkers: names, runStatic: new Set(names), ci: new Set() };
  const prev = process.env.CHECKER_MUTATION_PARALLEL;
  process.env.CHECKER_MUTATION_PARALLEL = String(cap);
  let outcome;
  try {
    outcome = await runCases(ctx, manifest, { json: true, onlyCsv: names.join(","), metaInject: "" });
  } finally {
    if (prev === undefined) delete process.env.CHECKER_MUTATION_PARALLEL;
    else process.env.CHECKER_MUTATION_PARALLEL = prev;
  }
  assert.equal(outcome.errorNames.length, 0, `fixture cases must not error: ${JSON.stringify(outcome.errorNames)}`);
  assert.equal(outcome.executed.length, 89, "all 89 fixture cases must have run");
  return peakOverlap(fs.readFileSync(events, "utf8"));
}

test("fanout-bound AC2: 89-case pool peak ≤ the derived cap, and the old nproc cap opens MORE", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmc-fanout-"));
  tmpDirs.push(tmp);
  const derivedText = printConcurrency(["--value"]).stdout.trim();
  assert.match(derivedText, /^[0-9]+$/, `the derivation must yield a cap (got ${JSON.stringify(derivedText)})`);
  const derived = Number(derivedText);
  const nproc = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;

  const boundedPeak = await measurePoolPeak(derived, tmp);
  assert.ok(boundedPeak <= derived, `pool peak ${boundedPeak} must never exceed the derived cap ${derived}`);
  assert.ok(boundedPeak >= 2, `the pool must actually run cases concurrently (peak was ${boundedPeak})`);

  if (nproc > derived) {
    const nprocPeak = await measurePoolPeak(nproc, tmp);
    assert.ok(nprocPeak > boundedPeak,
      `the pre-fix cap (nproc=${nproc}) must open MORE cases at once than the derived cap (${derived}): nproc peak ${nprocPeak} vs derived peak ${boundedPeak}`);
    assert.ok(nprocPeak <= Math.min(89, nproc), `nproc-arm peak ${nprocPeak} must not exceed min(89, nproc=${nproc})`);
  }
});



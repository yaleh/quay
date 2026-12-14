// @test-group engine
// static-gate-ci-scope.test.mjs — tasks/gap-ci-unevaluable-guarders-input-or-exemption
//
// WHAT THIS PINS. Two static checkers printed `STATIC_CHECK_NOT_EVALUATED: <name>` on EVERY CI run
// (runs 49217579578 / 49288369795) while the same commit evaluated fine on the active host. A line
// that appears every run and is always skipped makes "never evaluated on CI" indistinguishable from
// "evaluated and passed" (硬规则 9). The fix has two halves:
//   · 补输入  — `direct-to-develop-bypass-check` (its clean-checkout reflog form). Pinned by its own
//     test file (`direct-to-develop-bypass-check.test.mjs`, the real-`git clone` arm).
//   · 具名豁免 — `gate-event-coverage-check` (its carrier is a gitignored production ledger). THIS file.
//
// The declaration surface is `plugin/scripts/static-gate-ci-scope.txt`, read at run time by
// `plugin/scripts/checker-cost-lib.sh`. Every arm below is paired with its negative control, so the
// mechanism — not a hard-coded name list — is what is measured (硬规则 4 推论三):
//   ① SURFACE: the real file is machine-readable (4 `|`-separated fields, ciScope in the closed set,
//      why + executor non-empty), declares `gate-event-coverage-check`, and does NOT declare
//      `direct-to-develop-bypass-check` (that one was FIXED, not exempted — an exemption added there
//      would turn a missing input-read into a silence).
//   ② EMITTER (sync): declared + exit 3 ⇒ NO `STATIC_CHECK_NOT_EVALUATED:` line, but the item appears
//      in this run's list (`STATIC_GATE_NOT_EVALUATED_THIS_RUN:`); undeclared + exit 3 ⇒ the original
//      line, unchanged. ⛔ 不得只是把打印删掉: the list arm is asserted, not just the absence.
//   ③ EMITTER (parallel): same split on the path the full suite and the scoped gate actually run
//      (`RUN_CHECKER_PARALLEL=1` + `run_checker_parallel_wait`).
//   ④ ANTI-CHEAT: an unreadable/missing surface silences NOTHING (every exit-3 checker keeps its
//      per-item line) — a broken declaration table must never become a universal silencer.
//   ⑤ DERIVED, NOT RESTATED: `static_ci_scope_dump` prints what the file says (a fixture row appears,
//      its removal removes the line), and the real dump names `gate-event-coverage-check`.
// The checker BODIES are `bash -c 'exit 3'` fixtures — they are not what is under test; the harness
// sources the REAL checker-cost-lib.sh (a copy of the emitter would measure the copy).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(HERE, "..", "..");
const COST_LIB = path.join(REPO_ROOT, "plugin", "scripts", "checker-cost-lib.sh");
const SURFACE = path.join(REPO_ROOT, "plugin", "scripts", "static-gate-ci-scope.txt");

// Every fixture dir is reaped in one `after()` — an unpaired mkdtemp reds tmp-leak-pairing-check and
// the test-isolation ratchet (the sibling checkers' own note; same convention as its neighbours).
const made = [];
after(() => {
  for (const d of made) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
});

function tmpdir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
}

/** Parse a declaration surface the way checker-cost-lib.sh does: `#`/blank skipped, 4 `|` fields. */
function parseSurface(text) {
  const rows = [];
  const malformed = [];
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) continue;
    if (line.trimStart().startsWith("#")) continue;
    const fields = line.split("|");
    if (fields.length !== 4) {
      malformed.push(line);
      continue;
    }
    const [name, ciScope, why, executor] = fields.map((f) => f.trim());
    rows.push({ name, ciScope, why, executor });
  }
  return { rows, malformed };
}

/**
 * Run a bash harness that sources the REAL checker-cost-lib.sh with a chosen declaration surface and
 * the given `run_checker` invocations. `parallel: true` uses the mode the full suite and the scoped
 * gate both set (RUN_CHECKER_PARALLEL=1) and finishes with run_checker_parallel_wait.
 */
function runEmitterHarness({ surfacePath, invocations, parallel }) {
  const dir = tmpdir("scope-emitter-");
  const harness = path.join(dir, "harness.sh");
  const lines = [
    "set -uo pipefail",
    `export CHECKER_COST_FILE=${JSON.stringify(path.join(dir, "checker-cost.jsonl"))}`,
    `export CHECKER_CI_SCOPE_FILE=${JSON.stringify(surfacePath)}`,
    `source ${JSON.stringify(COST_LIB)}`,
    ...(parallel ? ["RUN_CHECKER_PARALLEL=1"] : []),
    ...invocations,
    ...(parallel ? ["run_checker_parallel_wait; echo \"WAIT_RC=$?\""] : []),
  ];
  fs.writeFileSync(harness, lines.join("\n") + "\n", "utf8");
  const res = spawnSync("bash", [harness], { encoding: "utf8" });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

const NOT_EVALUATED = (name) => `STATIC_CHECK_NOT_EVALUATED: ${name}`;

// ── ① the real declaration surface ───────────────────────────────────────────────────────────────────
test("SURFACE — the real declaration file is machine-readable and declares exactly the ruled identity", () => {
  assert.ok(fs.existsSync(SURFACE), `declaration surface must exist: ${SURFACE}`);
  const { rows, malformed } = parseSurface(fs.readFileSync(SURFACE, "utf8"));
  assert.deepEqual(malformed, [], "every non-comment line must have exactly 4 `|`-separated fields");
  assert.ok(rows.length >= 1, "the surface must declare at least the one ruled exemption (an empty surface would be a silent pass)");
  for (const r of rows) {
    assert.match(r.name, /^[a-z0-9-]+$/, `checker names are [a-z0-9-]+ (got ${JSON.stringify(r.name)})`);
    assert.equal(r.ciScope, "not-applicable", "ciScope is a closed set; only not-applicable is defined today");
    assert.ok(r.why.length >= 20, `${r.name}: the declaration must carry a real WHY (a bare label is not a reason)`);
    assert.ok(r.executor.length >= 10, `${r.name}: the declaration must name WHO evaluates it instead`);
  }
  const gateEvent = rows.find((r) => r.name === "gate-event-coverage-check");
  assert.ok(gateEvent, "gate-event-coverage-check must be declared ciScope=not-applicable (its carrier is a gitignored production ledger)");
  assert.equal(gateEvent.ciScope, "not-applicable");
  // ⛔ NEGATIVE CONTROL — this is the half that was FIXED instead of exempted. If someone ever adds it
  // here, a missing input-read silently becomes a declared silence: the exact defect this task cures.
  assert.equal(
    rows.find((r) => r.name === "direct-to-develop-bypass-check"),
    undefined,
    "direct-to-develop-bypass-check was made EVALUABLE on a clean checkout (clone/ref-creation reflog) — declaring it not-applicable would re-hide that",
  );
});

// ── ② sync emitter ──────────────────────────────────────────────────────────────────────────────────
test("EMITTER (sync) — declared ⇒ run-list line instead of the per-item line; undeclared ⇒ the per-item line, unchanged", () => {
  const dir = tmpdir("scope-sync-");
  const surface = path.join(dir, "scope.txt");
  fs.writeFileSync(surface, "declared-fixture|not-applicable|why: its carrier only exists on the active host|executor: the active host's static gate\n", "utf8");
  const r = runEmitterHarness({
    surfacePath: surface,
    parallel: false,
    invocations: [
      `run_checker "declared-fixture" bash -c 'exit 3'`,
      `run_checker "undeclared-fixture" bash -c 'exit 3'`,
    ],
  });
  assert.equal(r.status, 0, `exit 3 must never fail-closed: ${r.stderr}`);
  // declared: NOT the skipped-in-every-log line …
  assert.equal(r.stderr.includes(NOT_EVALUATED("declared-fixture")), false,
    "a DECLARED checker must not print STATIC_CHECK_NOT_EVALUATED (that is the line every reader learned to skip)");
  // … but NOT deleted either: it is in this run's list.
  assert.match(r.stderr, /STATIC_GATE_NOT_EVALUATED_THIS_RUN: declared-fixture ciScope=not-applicable/,
    `the declared item must appear in the run's not-evaluated list (⛔ not merely suppressed): ${r.stderr}`);
  // undeclared: unchanged, per-occurrence line — the anti-cheat half.
  assert.match(r.stderr, new RegExp(`^${NOT_EVALUATED("undeclared-fixture")}$`, "m"),
    `an UNDECLARED checker must still print its per-item line: ${r.stderr}`);
  assert.equal(/STATIC_GATE_NOT_EVALUATED_THIS_RUN:.*undeclared-fixture/.test(r.stderr), false,
    "an undeclared checker must NOT be laundered into the declared list");
});

// ── ③ parallel emitter (the path the full suite + scoped gate run) ──────────────────────────────────
test("EMITTER (parallel) — the same declared/undeclared split as the mode the suite actually runs", () => {
  const dir = tmpdir("scope-par-");
  const surface = path.join(dir, "scope.txt");
  fs.writeFileSync(surface, "declared-fixture|not-applicable|why: carrier is production-only state|executor: run_static_checks on the active host\n", "utf8");
  const r = runEmitterHarness({
    surfacePath: surface,
    parallel: true,
    invocations: [
      `run_checker "declared-fixture" bash -c 'exit 3'`,
      `run_checker "undeclared-fixture" bash -c 'exit 3'`,
    ],
  });
  assert.match(r.stdout, /WAIT_RC=0/, `NOT-EVALUATED is a third state, never fail-closed: ${r.stdout}${r.stderr}`);
  assert.equal(r.stderr.includes(NOT_EVALUATED("declared-fixture")), false,
    "parallel path: a declared checker must not print the per-item line");
  assert.match(r.stderr, /STATIC_GATE_NOT_EVALUATED_THIS_RUN: 1 declared item\(s\): declared-fixture \(ciScope=not-applicable\)/,
    `parallel path: the declared item must be listed for the run: ${r.stderr}`);
  assert.match(r.stderr, new RegExp(`^${NOT_EVALUATED("undeclared-fixture")}$`, "m"),
    `parallel path: an undeclared checker keeps its per-item line: ${r.stderr}`);
});

// ── ④ anti-cheat: a broken surface silences nothing ─────────────────────────────────────────────────
test("ANTI-CHEAT — an UNREADABLE declaration surface silences nothing (fail-loud, never a universal silencer)", () => {
  const dir = tmpdir("scope-missing-");
  const r = runEmitterHarness({
    surfacePath: path.join(dir, "does-not-exist.txt"),
    parallel: true,
    invocations: [
      `run_checker "would-have-been-declared" bash -c 'exit 3'`,
      `run_checker "another-one" bash -c 'exit 3'`,
    ],
  });
  assert.match(r.stderr, new RegExp(`^${NOT_EVALUATED("would-have-been-declared")}$`, "m"),
    `a missing surface must NOT suppress anything: ${r.stderr}`);
  assert.match(r.stderr, new RegExp(`^${NOT_EVALUATED("another-one")}$`, "m"), `both keep their lines: ${r.stderr}`);
  assert.equal(/STATIC_GATE_NOT_EVALUATED_THIS_RUN:/.test(r.stderr), false,
    "with no readable surface nothing may be laundered into the declared list");
});

// ── ⑤ the armed set is DERIVED from the surface (not restated in code/prose) ────────────────────────
test("DERIVED — the declared set is read out of the file each run (fixture row appears; the real file's row appears)", () => {
  const dir = tmpdir("scope-dump-");
  const surface = path.join(dir, "scope.txt");
  fs.writeFileSync(surface, [
    "# a comment line is not a declaration",
    "fixture-checker|not-applicable|why: fixture carrier is absent on CI|executor: the active host's gate",
  ].join("\n") + "\n", "utf8");
  const harness = path.join(dir, "dump.sh");
  fs.writeFileSync(harness, [
    "set -uo pipefail",
    `export CHECKER_COST_FILE=${JSON.stringify(path.join(dir, "cost.jsonl"))}`,
    `export CHECKER_CI_SCOPE_FILE=${JSON.stringify(surface)}`,
    `source ${JSON.stringify(COST_LIB)}`,
    "static_ci_scope_dump",
  ].join("\n") + "\n", "utf8");
  const res = spawnSync("bash", [harness], { encoding: "utf8" });
  const stderr = res.stderr ?? "";
  assert.match(stderr, /STATIC_GATE_CI_SCOPE_DECLARED: fixture-checker ciScope=not-applicable/,
    `the dump must be derived from the FILE (a fixture row must appear): ${stderr}`);
  assert.equal(stderr.includes("a comment line is not a declaration"), false, "comments are not declarations");
  assert.match(stderr, /STATIC_GATE_CI_SCOPE_SURFACE: 1 declaration\(s\) read from/, `the dump must report the count it read: ${stderr}`);

  // The real file, through the same dump: the armed set's CI exemption is a READING, not a prose claim.
  const realHarness = path.join(dir, "dump-real.sh");
  fs.writeFileSync(realHarness, [
    "set -uo pipefail",
    `export CHECKER_COST_FILE=${JSON.stringify(path.join(dir, "cost-real.jsonl"))}`,
    `unset CHECKER_CI_SCOPE_FILE`,
    `source ${JSON.stringify(COST_LIB)}`,
    "static_ci_scope_dump",
  ].join("\n") + "\n", "utf8");
  const real = spawnSync("bash", [realHarness], { encoding: "utf8" });
  assert.match(real.stderr ?? "", /STATIC_GATE_CI_SCOPE_DECLARED: gate-event-coverage-check ciScope=not-applicable/,
    `the real surface's declaration must be what the run reads (no restatement in code): ${real.stderr}`);
});

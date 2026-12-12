// @test-group engine
// ci-bounded-concurrency.test.mjs — CI's suite call must carry an EXPLICIT, BOUNDED concurrency
// and run inside a NAMED cgroup scope (tasks/gap-ci-self-hosted-runner-shares-fleet-host).
//
// WHY THIS FILE EXISTS. The self-hosted `tokyo-alpha` runner and the local quay driver fleet are
// the SAME 128 vCPU / 246 GB host, and the per-repo suite lock (plugin/scripts/suite-lock-slots.ts)
// cannot see the CI container at all: different checkout, different cgroup, same machine. Every
// other concurrency source on this box is budgeted (`.quay/config.yml` `suite:` knobs, the driver's
// lane derivation, process-budget.sh); CI was not. Measured 2026-11-06: this job bootstraps
// `.quay/config.yml` from the example (`suite: max_oversubscription: 1`) so its host-derived knobs
// read `nproc` — 123 main lanes + 64 serial + 64 lowconc — while a CI job was observed running
// 19 `node --test` workers next to the fleet's.
//
// THE PREDICATE IS POSITION-BASED (硬规则 2). A comment, a `#` line, or prose in the job header
// that MENTIONS `--test-concurrency` must never satisfy it — the flag has to be in the shell that
// actually executes, and the two phase knobs have to be in the step's `env:` mapping (a mention in
// the run script is not an env var). That is why the judgement parses the workflow as YAML and
// then tokenizes the shell text with a quote-aware comment stripper, instead of grepping the file.
//
// FALSIFIABILITY (硬规则 3b + 4c). The mutation controls at the bottom re-run the SAME predicates
// over mutated copies of the real carriers and require each to go RED:
//   • the `--test-concurrency=N` literal deleted            → missing-literal
//   • the literal replaced by `$(nproc)` (host-derived)     → non-literal
//   • the flag moved into a comment line                    → missing-literal (position, not text)
//   • the named cgroup scope's `--unit=` dropped            → missing-scope
//   • the host-budget doc's CI row deleted                  → missing budget declaration
// Each mutant is first asserted to DIFFER from the original: a mutation that silently did not
// mutate would make the control vacuously green.
//
// ⛔ No fixture seam: every assertion is about the repository's own ci.yml and its own budget doc.
// A seam that let a fixture satisfy these predicates would prove only that the check can produce a
// reading, not that the production carrier has one (硬规则 4 推论三).
//
// Run:
//   scripts/test.sh plugin/test/ci-bounded-concurrency.test.mjs
//   node --test plugin/test/ci-bounded-concurrency.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CI_YML = join(repoRoot, ".github", "workflows", "ci.yml");
const HOST_BUDGET = join(repoRoot, "docs", "operations", "host-budget.md");

/** The one job + step that run the suite. Named (not "any step containing test.sh") so a second
 *  suite invocation elsewhere cannot satisfy the budget on the real one's behalf. */
const JOB_ID = "test";
const STEP_NAME = "Run tests";

/**
 * Strip shell comments while KEEPING quoted content.
 *
 * Why not `text.replace(/#.*$/gm, "")`: a full-line `#` comment is easy, but this workflow's step
 * also carries `bash -c '…'` with `#`-free content today — a naive strip would one day delete a
 * quoted `#` and silently change what the predicate is looking at. Tracking quote state costs ten
 * lines and makes "the flag is in a comment" a real, testable failure instead of an accident.
 *
 * Only `#` that starts a WORD counts as a comment start (shell rule): `foo#bar` stays intact.
 */
export function stripShellComments(src) {
  // Pass 1 — LINE-level: a line whose first non-whitespace character is `#` is a comment HERE.
  // This is deliberately indifferent to quote state, because this workflow's suite block is a
  // nested script (`bash -c '…'`): a `#` at the start of a line inside those quotes is a comment
  // for the INNER shell and nothing executes it, even though the outer shell sees a quoted
  // character. Without this pass, "move the flag into a comment" would satisfy the predicate —
  // the exact text-vs-position confusion 硬规则 2 exists to prevent.
  const withoutLineComments = src
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");

  // Pass 2 — INLINE, quote-aware: a `#` that starts a word outside quotes ends the line.
  let out = "";
  let quote = null;
  let prevNonSpace = "\n";
  for (let i = 0; i < withoutLineComments.length; i += 1) {
    const ch = withoutLineComments[i];
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
      prevNonSpace = ch === " " || ch === "\t" ? prevNonSpace : ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      prevNonSpace = ch;
      continue;
    }
    if (ch === "#" && (prevNonSpace === "\n" || prevNonSpace === ";" || prevNonSpace === "&")) {
      // Comment to end of line — emit nothing, keep the newline.
      while (i < withoutLineComments.length && withoutLineComments[i] !== "\n") i += 1;
      out += "\n";
      prevNonSpace = "\n";
      continue;
    }
    out += ch;
    prevNonSpace = ch === " " || ch === "\t" ? prevNonSpace : ch;
  }
  return out;
}

/** Locate the suite-running step in a parsed workflow document. Returns {job, step} or null. */
function findSuiteStep(doc) {
  const job = doc?.jobs?.[JOB_ID];
  if (!job || !Array.isArray(job.steps)) return null;
  const step = job.steps.find((s) => s?.name === STEP_NAME && typeof s?.run === "string");
  return step ? { job, step } : null;
}

/** Every failure ENUMERATED (硬规则 3: a boolean collapses "no flag", "flag from nproc" and
 *  "two contradicting flags" into one indistinguishable red). */
const F = {
  NO_JOB: "no-suite-job",
  MAIN_MISSING: "main-concurrency-missing",
  MAIN_NOT_LITERAL: "main-concurrency-not-a-literal",
  MAIN_DUPLICATE: "main-concurrency-duplicated",
  PHASE_MISSING: "phase-concurrency-missing",
  PHASE_NOT_LITERAL: "phase-concurrency-not-a-literal",
  SCOPE_MISSING: "named-scope-missing",
  SCOPE_NOT_UNIQUE: "named-scope-not-unique-per-run",
  SCOPE_UNCHECKED: "named-scope-not-asserted",
};

/**
 * P1+P2 — the suite call is BOUNDED BY LITERALS.
 *
 * `--test-concurrency=<integer>` in the executed shell (comment-stripped), and both phase knobs in
 * the step's `env:` with integer values. A `${{ … }}` expression, a `$(nproc)`, or an env var
 * reference is NOT a bound: it is a host reading wearing a bound's clothes — on this 128-core box
 * it resolves to exactly the unbounded value the task was filed about (硬规则 4 推论二).
 */
export function judgeBoundedConcurrency(yamlText) {
  const failures = [];
  let doc;
  try {
    doc = YAML.parse(yamlText);
  } catch (err) {
    return { ok: false, failures: [`${F.NO_JOB}: unparseable YAML (${err.message})`] };
  }
  const found = findSuiteStep(doc);
  if (!found) return { ok: false, failures: [`${F.NO_JOB}: no job '${JOB_ID}' step '${STEP_NAME}'`] };

  const script = stripShellComments(found.step.run);
  const tokens = [...script.matchAll(/--test-concurrency(?:=|\s+)(\S+)/g)].map((m) => m[1]);

  if (tokens.length === 0) failures.push(`${F.MAIN_MISSING}: no --test-concurrency in the executed shell`);
  if (tokens.length > 1) failures.push(`${F.MAIN_DUPLICATE}: ${tokens.length} --test-concurrency tokens (${tokens.join(", ")})`);
  for (const tok of tokens) {
    if (!/^\d+$/.test(tok)) failures.push(`${F.MAIN_NOT_LITERAL}: --test-concurrency=${tok} is host/expression-derived, not a literal bound`);
    else if (Number(tok) < 1) failures.push(`${F.MAIN_NOT_LITERAL}: --test-concurrency=${tok} is not a positive lane count`);
  }

  const env = found.step.env ?? {};
  for (const key of ["QUAY_SERIAL_CONCURRENCY", "QUAY_LOWCONC_CONCURRENCY"]) {
    const value = env[key];
    if (value === undefined) {
      failures.push(`${F.PHASE_MISSING}: ${key} not declared on the '${STEP_NAME}' step — the phase lanes fall back to the host reading`);
      continue;
    }
    if (!/^\d+$/.test(String(value))) {
      failures.push(`${F.PHASE_NOT_LITERAL}: ${key}=${JSON.stringify(value)} is not a literal lane count`);
    }
  }

  return { ok: failures.length === 0, failures };
}

/**
 * P3 — the suite runs inside a NAMED, PER-RUN cgroup scope, and the scope is ASSERTED, not assumed.
 *
 * Three position-based requirements on the executed shell:
 *   1. a `systemd-run` invocation carrying `--scope` and `--unit=`;
 *   2. the unit token is not a bare literal (`$` must appear) — a fixed name would collide across
 *      the concurrent runs the workflow's own `concurrency:` block still allows on DIFFERENT refs;
 *   3. the script READS `/proc/self/cgroup` — without a reading, "it ran in a scope" is exactly the
 *      kind of claim that cannot take false (硬规则 4), and this whole task is about a placement
 *      nobody could see.
 */
export function judgeNamedScope(yamlText) {
  const failures = [];
  let doc;
  try {
    doc = YAML.parse(yamlText);
  } catch (err) {
    return { ok: false, failures: [`${F.NO_JOB}: unparseable YAML (${err.message})`] };
  }
  const found = findSuiteStep(doc);
  if (!found) return { ok: false, failures: [`${F.NO_JOB}: no job '${JOB_ID}' step '${STEP_NAME}'`] };

  const script = stripShellComments(found.step.run);
  const unitMatch = script.match(/--unit(?:=|\s+)(\S+)/);

  const hasSystemdRunScope = /systemd-run\b[^\n]*--scope|--scope\b[^\n]*systemd-run/.test(script);
  if (!hasSystemdRunScope || !unitMatch) {
    failures.push(`${F.SCOPE_MISSING}: the suite is not wrapped in \`systemd-run --scope --unit=…\``);
  } else {
    const unit = unitMatch[1];
    if (!unit.includes("$")) failures.push(`${F.SCOPE_NOT_UNIQUE}: --unit=${unit} is a fixed name (concurrent runs collide)`);
    if (!/(\/proc\/self\/cgroup|systemctl[^\n]*show)/.test(script)) {
      failures.push(`${F.SCOPE_UNCHECKED}: the step never reads /proc/self/cgroup (or systemctl show) — the scope claim is unfalsifiable`);
    }
  }

  return { ok: failures.length === 0, failures };
}

/**
 * P4 — the host-budget doc declares CI as a CONSUMER, and its numbers are the workflow's.
 *
 * The task's rule is that the placement decision is recorded where the host budget is declared —
 * a doc that names the runner but quotes a stale budget would be drift, so the values are
 * cross-checked against the workflow instead of being trusted on their own.
 */
export function judgeHostBudgetDoc(docText, yamlText) {
  const failures = [];
  const bound = judgeBoundedConcurrency(yamlText);
  const numbers = new Set();
  const script = (() => {
    const doc = YAML.parse(yamlText);
    const found = findSuiteStep(doc);
    return found ? stripShellComments(found.step.run) : "";
  })();
  for (const m of script.matchAll(/--test-concurrency(?:=|\s+)(\S+)/g)) numbers.add(m[1]);

  // Every consumer row that names the runner — the doc has more than one such table (the sources
  // inventory and the budget itself), so the judgement is "SOME row carries both the job name and
  // the budget", not "the first matching row does". A predicate pinned to row ORDER would go red on
  // a harmless reordering and green on a budget row that had been gutted elsewhere.
  const rows = docText.split("\n").filter((l) => l.includes("|"));
  const ciRows = rows.filter((l) => /gh-runner-quay|tokyo-alpha/.test(l));
  if (ciRows.length === 0) {
    failures.push("host-budget-doc: no table row names the CI runner (gh-runner-quay / tokyo-alpha)");
  } else {
    const env = YAML.parse(yamlText)?.jobs?.[JOB_ID]?.steps?.find((s) => s?.name === STEP_NAME)?.env ?? {};
    const declared = [...numbers, String(env.QUAY_SERIAL_CONCURRENCY ?? ""), String(env.QUAY_LOWCONC_CONCURRENCY ?? "")].filter(Boolean);
    const carriesBudget = ciRows.some(
      (row) => /\btest\b/.test(row) && declared.every((n) => new RegExp(`\\b${n}\\b`).test(row)),
    );
    if (!carriesBudget) {
      failures.push(
        `host-budget-doc: no CI row names the job ('test') AND carries the workflow's values (${declared.join(", ")}) — doc and workflow disagree`,
      );
    }
  }
  if (!bound.ok) {
    // The doc check is about the doc, but a doc certifying an unbounded job is worse than useless.
    failures.push(`host-budget-doc: the workflow it certifies is not bounded (${bound.failures[0]})`);
  }
  return { ok: failures.length === 0, failures };
}

const REAL_CI = readFileSync(CI_YML, "utf8");
const REAL_DOC = readFileSync(HOST_BUDGET, "utf8");

test("AC1: the CI suite call is bounded by LITERAL lane counts (main + both phase lanes)", () => {
  const r = judgeBoundedConcurrency(REAL_CI);
  assert.deepEqual(r.failures, [], `bounded-concurrency predicate failed:\n  ${r.failures.join("\n  ")}`);
  assert.equal(r.ok, true);
});

test("AC2: the CI suite runs inside a NAMED per-run cgroup scope and the step READS /proc/self/cgroup", () => {
  const r = judgeNamedScope(REAL_CI);
  assert.deepEqual(r.failures, [], `named-scope predicate failed:\n  ${r.failures.join("\n  ")}`);
  assert.equal(r.ok, true);
});

test("AC3: docs/operations/host-budget.md names the CI runner + job and carries the workflow's budget", () => {
  const r = judgeHostBudgetDoc(REAL_DOC, REAL_CI);
  assert.deepEqual(r.failures, [], `host-budget-doc predicate failed:\n  ${r.failures.join("\n  ")}`);
  assert.equal(r.ok, true);
  // The doc must name the service that makes CI a consumer of THIS host, not a generic "CI".
  assert.match(REAL_DOC, /gh-runner-quay/);
});

// ── Mutation controls (硬规则 3b + 4c) ────────────────────────────────────────────────────────────
// Each mutant is (a) asserted to differ from the real carrier — a no-op mutation would make the
// control vacuously green — and (b) required to go RED on the SAME predicate.

test("mutation: deleting the --test-concurrency literal reds the bounded predicate", () => {
  const mutant = REAL_CI.replace("exec bash scripts/test.sh --test-concurrency=16", "exec bash scripts/test.sh");
  assert.notEqual(mutant, REAL_CI, "mutation did not change the document");
  const r = judgeBoundedConcurrency(mutant);
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => f.startsWith(F.MAIN_MISSING)), r.failures.join("; "));
});

test("mutation: a nproc-derived flag reds the bounded predicate (the defect this task is about)", () => {
  // Target the EXECUTED line, not the first textual occurrence: the step's header comment quotes
  // the same literal when explaining the budget, and mutating that comment would leave the real
  // flag intact — a vacuous control (measured: this is exactly what the first draft of this test
  // did, and it passed for the wrong reason until the assertion caught it).
  const mutant = REAL_CI.replace(
    /^(\s*)exec bash scripts\/test\.sh --test-concurrency=16$/m,
    "$1exec bash scripts/test.sh --test-concurrency=$(nproc)",
  );
  assert.notEqual(mutant, REAL_CI, "mutation did not change the document");
  const r = judgeBoundedConcurrency(mutant);
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => f.startsWith(F.MAIN_NOT_LITERAL)), r.failures.join("; "));
});

test("mutation: moving the flag into a COMMENT does not satisfy the predicate (position, not text)", () => {
  // Keep the block scalar's indentation: a mutation that produced invalid YAML would red the
  // predicate for the wrong reason ("unparseable"), which is not the property being tested.
  const mutant = REAL_CI.replace(
    /^(\s*)exec bash scripts\/test\.sh --test-concurrency=16$/m,
    "$1# exec bash scripts/test.sh --test-concurrency=16\n$1exec bash scripts/test.sh",
  );
  assert.notEqual(mutant, REAL_CI, "mutation did not change the document");
  const r = judgeBoundedConcurrency(mutant);
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => f.startsWith(F.MAIN_MISSING)), r.failures.join("; "));
});

test("mutation: dropping a phase lane bound reds the bounded predicate", () => {
  const mutant = REAL_CI.replace("QUAY_LOWCONC_CONCURRENCY: \"4\"", "");
  assert.notEqual(mutant, REAL_CI, "mutation did not change the document");
  const r = judgeBoundedConcurrency(mutant);
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => f.startsWith(F.PHASE_MISSING)), r.failures.join("; "));
});

test("mutation: dropping the scope's --unit= reds the named-scope predicate", () => {
  const mutant = REAL_CI.replace('--unit="${QUAY_CI_SCOPE_UNIT}" \\\n', "");
  assert.notEqual(mutant, REAL_CI, "mutation did not change the document");
  const r = judgeNamedScope(mutant);
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => f.startsWith(F.SCOPE_MISSING)), r.failures.join("; "));
});

test("mutation: deleting the CI row from the host-budget doc reds the doc predicate", () => {
  const mutant = REAL_DOC.split("\n").filter((l) => !/gh-runner-quay|tokyo-alpha|self-hosted/.test(l)).join("\n");
  assert.notEqual(mutant, REAL_DOC, "mutation did not change the document");
  const r = judgeHostBudgetDoc(mutant, REAL_CI);
  assert.equal(r.ok, false);
  assert.ok(r.failures.length > 0);
});

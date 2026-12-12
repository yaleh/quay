// shell-exec-bench.test.mjs — the AC1 coverage set for plugin/scripts/shell-exec-bench.ts
//   argv spaces / quotes, pipefail difference, signal, nonzero exit, global-scope rejection
// @test-group engine
// plus the parts that make the artifact falsifiable: the AC4 decision rule (improvement ≥15% ∧
// bootstrap CI lower > 0 ∧ production-weighted ≥15%), the semantic-hash gate (a mismatch makes a
// form INELIGIBLE regardless of speed), the EXEC-PROFILE-derived selection, and the shape gate.
//
// Hermetic: every fixture is a temp directory; ⛔ the real carriers are never read here (the
// production readings live in docs/analysis/shell-exec-bench.json and its own --check).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SCHEMA,
  VERSION,
  FORMS,
  CANDIDATE_MIN_IMPROVEMENT,
  DEFAULT_WARMUP,
  DEFAULT_MEASURE,
  shellQuote,
  buildShellCommand,
  resolveInvocation,
  runInvocation,
  runShellCommand,
  normalizeOutput,
  semanticKey,
  formSemantics,
  summarizeWall,
  pairedBootstrapP95Diff,
  mulberry32,
  finalizeDecision,
  findGlobalScope,
  validateArtifact,
  rankCallSites,
  selectSites,
  measureSite,
} from "../scripts/shell-exec-bench.ts";

const NODE = process.execPath;
const CWD = os.tmpdir();

// ── AC1(a): argv with spaces and quotes survives all three forms byte-exactly ────────────────────
test("AC1 quoting: spaces, quotes, $, *, newline round-trip identically through bash/dash/direct", () => {
  const payload = ["a b", 'c"d', "e'f", "$HOME", "*", "line\nbreak", "  pad  "];
  const argv = [NODE, "-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", ...payload];
  const expected = JSON.stringify(payload);
  const out = {};
  for (const form of FORMS) {
    const r = runInvocation(resolveInvocation(form, argv), { cwd: CWD, env: process.env });
    assert.equal(r.exit, 0, `${form}: exit ${r.exit} (stderr: ${r.stderr.slice(0, 300)})`);
    assert.equal(r.stdout, expected, `${form}: argv was re-interpreted by the shell`);
    out[form] = semanticKey(r);
  }
  assert.equal(new Set(Object.values(out)).size, 1, "the three forms must agree on the semantic hash");
});

test("AC1 quoting: shellQuote is the ONE quoting function and it is idempotent on safe tokens", () => {
  assert.equal(shellQuote("plain-1.x"), "plain-1.x");
  assert.equal(shellQuote("a b"), "'a b'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
  assert.equal(shellQuote(""), "''");
  assert.equal(buildShellCommand(["echo", "a b"]), "echo 'a b'");
  // the quoted form re-read by a real shell yields the original token
  const r = runShellCommand("dash", `printf '%s' ${shellQuote("x y'z")}`, { cwd: CWD });
  assert.equal(r.stdout, "x y'z");
});

// ── AC1(b): the pipefail difference between bash and dash is REAL and observable ────────────────
test("AC1 pipefail: bash honours `set -o pipefail`, dash refuses the option (a semantic split)", () => {
  const b = runShellCommand("bash", "set -o pipefail; false | true", { cwd: CWD });
  const d = runShellCommand("dash", "set -o pipefail; false | true", { cwd: CWD });
  assert.equal(b.exit, 1, "bash + pipefail must report the failing left side");
  assert.notEqual(d.exit, 0, "dash must not silently accept the bashism");
  assert.match(d.stderr, /Illegal option|pipefail/i);
  assert.notEqual(semanticKey(b), semanticKey(d), "the two shells are NOT semantically interchangeable here");
});

// ── AC1(c): signal death is recorded as a signal, not folded into an exit code ─────────────────
test("AC1 signal: a signal death is recorded as signal (exit null) and hashes differently from 143", () => {
  const bySignal = runInvocation({ file: "bash", args: ["-c", "kill -TERM $$"] }, { cwd: CWD });
  assert.equal(bySignal.signal, "SIGTERM");
  assert.equal(bySignal.exit, null);
  assert.equal(bySignal.timedOut, false);
  // The SAME death one subshell deeper is reported by bash as exit 143 with no signal: the two
  // must not collapse into one semantic identity, or a wrapping form could silently change it.
  const byExit = runInvocation({ file: "bash", args: ["-c", "(kill -TERM $BASHPID)"] }, { cwd: CWD });
  assert.equal(byExit.exit, 143);
  assert.equal(byExit.signal, null);
  assert.notEqual(semanticKey(bySignal), semanticKey(byExit));
  // A form that reported exit 143 where another reported SIGTERM is therefore INELIGIBLE, not faster.
  const forms = {
    bash: { ...mkForm("bash", series(10)), semantics: { hashes: ["sig"], stable: true, hash: "sig", exit: null, signal: "SIGTERM" } },
    dash: { ...mkForm("dash", series(1)), semantics: { hashes: ["143"], stable: true, hash: "143", exit: 143, signal: null } },
    direct: { ...mkForm("direct", series(1)), semantics: { hashes: ["143"], stable: true, hash: "143", exit: 143, signal: null } },
  };
  const d = finalizeDecision({ currentForm: "bash", forms, samples: { bash: series(10), dash: series(1), direct: series(1) }, productionMeanMs: 10 });
  assert.equal(d.state, "maintain");
  assert.ok(d.alternatives.every((a) => /semantic mismatch/.test(a.ineligibleReason)));
});

// ── AC1(d): nonzero exit is preserved through every form ────────────────────────────────────────
test("AC1 nonzero exit: exit 7 is preserved by bash, dash and direct", () => {
  const argv = ["bash", "-c", "exit 7"];
  const keys = [];
  for (const form of FORMS) {
    const r = runInvocation(resolveInvocation(form, argv), { cwd: CWD });
    assert.equal(r.exit, 7, `${form}: exit ${r.exit}`);
    keys.push(semanticKey(r));
  }
  assert.equal(new Set(keys).size, 1);
});

test("semantic hash: a volatile pid tag is the ONLY normalized token", () => {
  assert.equal(normalizeOutput("(node:1234) warning"), normalizeOutput("(node:98765) warning"));
  assert.notEqual(normalizeOutput("exit code 1234"), normalizeOutput("exit code 9999"));
  const a = { exit: 0, signal: null, stdout: "(node:1) x\n", stderr: "" };
  const b = { exit: 0, signal: null, stdout: "(node:2) x\n", stderr: "" };
  assert.equal(semanticKey(a), semanticKey(b));
  const c = { exit: 1, signal: null, stdout: "(node:1) x\n", stderr: "" };
  assert.notEqual(semanticKey(a), semanticKey(c));
});

// ── AC4: the decision rule (and its three gates) ───────────────────────────────────────────────
function mkForm(form, samples, hash = "same") {
  const sem = { hashes: [hash], stable: true, hash, exit: 0, signal: null };
  return {
    form, evaluated: true, notEvaluatedReason: null, samples: { n: samples.length },
    wall: summarizeWall(samples), resources: { userMs: 1, sysMs: 1, maxRssKb: 1, n: 1, source: "fixture" }, semantics: sem,
  };
}
// A spread sample series: P95 varies under resampling, so the bootstrap CI is a real interval
// (a near-constant series makes every resampled P95 identical and the CI degenerate).
const series = (v, n = 40) => Array.from({ length: n }, (_, i) => v * (1 + (i % 20) * 0.05));

test("AC4 candidate: ≥15% P95 gain, bootstrap CI lower > 0 AND ≥15% of the production mean", () => {
  const slow = series(10), fast = series(5); // baseline is the SLOW form; alternatives are 50% faster
  const forms = { bash: mkForm("bash", slow), dash: mkForm("dash", fast), direct: mkForm("direct", fast) };
  const d = finalizeDecision({ currentForm: "bash", forms, samples: { bash: slow, dash: fast, direct: fast }, productionMeanMs: 10 });
  assert.equal(d.state, "candidate");
  assert.equal(d.scope, "call-site");
  assert.ok(d.bestForm === "dash" || d.bestForm === "direct");
  const chosen = d.alternatives.find((a) => a.form === d.bestForm);
  assert.ok(chosen.improvementP95 >= CANDIDATE_MIN_IMPROVEMENT);
  assert.ok(chosen.bootstrap.ciLowerMs > 0);
  assert.ok(chosen.productionWeightedImprovement >= CANDIDATE_MIN_IMPROVEMENT);
  // the same delta on a 1000ms production command is NOT a candidate
  const d2 = finalizeDecision({ currentForm: "bash", forms, samples: { bash: slow, dash: fast, direct: fast }, productionMeanMs: 1000 });
  assert.equal(d2.state, "maintain");
  assert.match(d2.reason, /production-weighted/i);
});

test("AC4 maintain: a sub-15% gain never becomes a candidate however tight the CI", () => {
  const slow = series(10), slightly = series(9); // ~10% gain
  const forms = { bash: mkForm("bash", slow), dash: mkForm("dash", slightly), direct: mkForm("direct", slightly) };
  const d = finalizeDecision({ currentForm: "bash", forms, samples: { bash: slow, dash: slightly, direct: slightly }, productionMeanMs: 10 });
  assert.equal(d.state, "maintain");
  assert.match(d.reason, /< 15%/);
});

test("AC4 ineligible: a form whose semantic hash differs is excluded even if it is faster", () => {
  const base = series(10), cand = series(1);
  const forms = {
    bash: mkForm("bash", base, "baseline"),
    dash: mkForm("dash", cand, "DIFFERENT"),
    direct: mkForm("direct", cand, "DIFFERENT"),
  };
  const d = finalizeDecision({ currentForm: "bash", forms, samples: { bash: base, dash: cand, direct: cand }, productionMeanMs: 10 });
  assert.equal(d.state, "maintain");
  for (const a of d.alternatives) {
    assert.equal(a.eligible, false);
    assert.match(a.ineligibleReason, /semantic mismatch/);
  }
});

test("AC4 not-evaluated: an unstable baseline has NO identity to compare against", () => {
  const base = series(10);
  const forms = {
    bash: { ...mkForm("bash", base), semantics: { hashes: ["a", "b"], stable: false, hash: null, exit: 0, signal: null } },
    dash: mkForm("dash", series(5)), direct: mkForm("direct", series(5)),
  };
  const d = finalizeDecision({ currentForm: "bash", forms, samples: { bash: base, dash: series(5), direct: series(5) }, productionMeanMs: 10 });
  assert.equal(d.state, "ineligible");
});

test("bootstrap: deterministic from the seed and brackets the observed P95 difference", () => {
  const base = series(10), cand = series(5);
  const a = pairedBootstrapP95Diff(base, cand, { iterations: 300, seed: 7 });
  const b = pairedBootstrapP95Diff(base, cand, { iterations: 300, seed: 7 });
  assert.deepEqual(a, b, "same seed must reproduce the CI (or the criterion is unfalsifiable)");
  assert.ok(a.ciLowerMs < a.ciUpperMs);
  assert.ok(a.observedDiffMs > 0, "candidate is faster, so the observed difference is positive");
  assert.equal(pairedBootstrapP95Diff([], cand), null, "an empty sample has no CI (⛔ not a 0-width one)");
  // mulberry32 is the declared PRNG: two instances with one seed agree
  const r1 = mulberry32(42), r2 = mulberry32(42);
  assert.equal(r1(), r2());
});

test("summarizeWall: percentile convention (nearest-rank, from dist-stats) and empty policy null", () => {
  const s = summarizeWall([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(s.n, 10);
  assert.equal(s.p50, 5);
  assert.equal(s.p95, 10);
  assert.equal(s.mean, 5.5);
  assert.deepEqual(summarizeWall([]), { n: 0, p50: null, p95: null, min: null, max: null, mean: null });
});

// ── AC5: the global-scope rejection (structural, not a convention) ─────────────────────────────
test("AC5 global scope: findGlobalScope sees it anywhere, and validateArtifact rejects it", () => {
  assert.deepEqual(findGlobalScope({ a: { scope: "global" } }), ["$.a.scope"]);
  assert.deepEqual(findGlobalScope([{ deep: [{ scope: "call-site" }] }]), []);
  const a = validArtifact();
  assert.equal(validateArtifact(a).ok, true, JSON.stringify(validateArtifact(a).problems, null, 2));
  const g = validArtifact();
  g.sites[3].decision.scope = "global";
  const r = validateArtifact(g);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /global-scope/.test(p)), r.problems.join("\n"));
  const c = validArtifact();
  c.globalReplacementCount = 1;
  assert.equal(validateArtifact(c).ok, false);
  assert.match(validateArtifact(c).problems.join("\n"), /globalReplacementCount must be 0/);
  const i = validArtifact();
  i.implementedCallSiteChanges = 2;
  assert.equal(validateArtifact(i).ok, false);
  assert.match(validateArtifact(i).problems.join("\n"), /implementedCallSiteChanges must be 0/);
});

// ── shape gate: a missing field is a PROBLEM, never a default ──────────────────────────────────
test("shape gate: missing measure / short site list / missing semantic hash all fail closed", () => {
  const a = validArtifact();
  assert.equal(validateArtifact(a).ok, true);
  a.method.measure = 3;
  assert.ok(validateArtifact(a).problems.some((p) => /measure must be ≥100/.test(p)));
  const b = validArtifact();
  b.sites = b.sites.slice(0, 9);
  assert.ok(validateArtifact(b).problems.some((p) => /≥10 measured call sites/.test(p)));
  const c = validArtifact();
  c.sites[0].forms.dash.semantics.hash = null;
  assert.ok(validateArtifact(c).problems.some((p) => /semantic hash missing/.test(p)));
  const d = validArtifact();
  d.sites[0].forms.direct = undefined;
  assert.ok(validateArtifact(d).problems.some((p) => /one of the three forms is absent/.test(p)));
});

/** A structurally valid artifact (10 sites). Values are fixtures — this tests the SHAPE gate only;
 *  the production readings live in the committed artifact checked by `--check`. */
function validArtifact() {
  const wall = { n: 100, p50: 1, p95: 2, min: 0.5, max: 3, mean: 1.2 };
  const site = (i) => ({
    id: `site-${i}`, rank: i + 1, carrier: "fan-in-step-trace", stage: "shell",
    production: { source: "x.ts:1", currentForm: "direct", argvShape: ["x"], n: 10, cumulativeMs: 100, meanMs: 10 },
    fixture: { argv: ["bash", "-c", "true"], cwd: "/tmp", workload: "full", note: "n", directEligible: true },
    forms: Object.fromEntries(FORMS.map((f) => [f, {
      form: f, evaluated: true, notEvaluatedReason: null, samples: { n: 100 }, wall,
      resources: { userMs: 1, sysMs: 1, maxRssKb: 1, n: 5, source: "gnu-time" },
      semantics: { hashes: ["h"], stable: true, hash: "h", exit: 0, signal: null },
    }])),
    decision: { state: "maintain", scope: "call-site", baselineForm: "direct", bestForm: null, alternatives: [], productionMeanMs: 10, reason: "fixture" },
  });
  return {
    schema: SCHEMA, version: VERSION, generatedAt: new Date(0).toISOString(), host: {}, window: {},
    method: { warmup: DEFAULT_WARMUP, measure: DEFAULT_MEASURE },
    selection: { measured: Array.from({ length: 10 }, (_, i) => `site-${i}`), excluded: [], ranked: [] },
    sites: Array.from({ length: 10 }, (_, i) => site(i)),
    globalReplacementCount: 0,
    implementedCallSiteChanges: 0,
    summary: { measured: 10, candidates: 0, maintain: 10, ineligible: 0, notEvaluated: 0, globalReplacementCount: 0 },
  };
}

// ── selection: derived from the profile's carriers, never hand-picked ──────────────────────────
test("selection: ranks by cumulative wall time in the frozen window and excludes in-process steps", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shell-bench-select-"));
  try {
    fs.mkdirSync(path.join(root, "docs", "analysis"), { recursive: true });
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    const window = { start: "2026-01-01T00:00:00.000Z", end: "2026-01-02T00:00:00.000Z", hours: 24, timezone: "UTC" };
    const trace = path.join(root, ".quay", "fan-in-step-trace.jsonl");
    const cost = path.join(root, ".quay", "checker-cost.jsonl");
    const ts = "2026-01-01T12:00:00.000Z";
    const lines = [];
    // delta-shadow is in-process and must never be ranked as a call site, however large
    lines.push({ event: "step-end", step: "delta-shadow", ts, durationMs: 9_000_000 });
    lines.push({ event: "step-end", step: "merge-develop", ts, durationMs: 300 });
    lines.push({ event: "step-end", step: "merge-develop", ts, durationMs: 200 });
    lines.push({ event: "step-end", step: "anti-drift", ts, durationMs: 50 });
    // outside the window: must not count
    lines.push({ event: "step-end", step: "typecheck", ts: "2025-12-01T00:00:00.000Z", durationMs: 9_000_000 });
    fs.writeFileSync(trace, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    fs.writeFileSync(cost, [
      { name: "ready-pool-check", ms: 1000, n: 1, load: 1, at: ts },
      { name: "ready-pool-check", ms: 1000, n: 1, load: 1, at: ts },
      { name: "instrument-failure-check", ms: 10, n: 1, load: 1, at: ts },
    ].map((l) => JSON.stringify(l)).join("\n") + "\n");
    fs.writeFileSync(path.join(root, "docs", "analysis", "execution-throughput-profile-72h.json"), JSON.stringify({
      window, projects: [{ id: "quay", sources: [
        { type: "fan-in-step-trace", path: trace },
        { type: "checker-cost", path: cost },
      ] }],
    }));
    // register a fake script registry? rankCallSites uses the real SITES registry; assert on shapes
    const profile = {
      window,
      sources: { "fan-in-step-trace": trace, "checker-cost": cost },
    };
    const r = rankCallSites(profile);
    assert.equal(r.ok, true);
    const ids = r.ranked.map((e) => e.id);
    assert.ok(ids.indexOf("ready-pool-check") < ids.indexOf("merge-develop"), "1000+1000ms outranks 500ms");
    assert.equal(r.ranked.find((e) => e.id === "delta-shadow").inProcess, true);
    assert.equal(r.ranked.find((e) => e.id === "delta-shadow").timable, false);
    assert.equal(r.ranked.some((e) => e.id === "typecheck"), false, "records outside the frozen window must not count");
    assert.equal(r.ranked.find((e) => e.id === "merge-develop").cumulativeMs, 500);
    const sel = selectSites(profile, { limit: 10, root });
    assert.ok(Array.isArray(sel.measured));
    assert.ok(Array.isArray(sel.excluded));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── per-site measurement: interleaving + hashing, on a trivial real site ───────────────────────
test("measureSite: warmup/measure counts are exact, all three forms share one hash", () => {
  const def = {
    id: "unit-fixture", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "test", argv: () => ["bash", "-c", "printf ok"], directEligible: true,
    workload: "unit", note: "unit",
  };
  const ranked = { id: "unit-fixture", carrier: "fan-in-step-trace", stage: "shell", n: 1, cumulativeMs: 1, meanMs: 1, inProcess: false, registry: true, timable: true, reason: null };
  const res = measureSite(def, { root: CWD, repo: CWD, head: "HEAD", scriptsDir: CWD }, ranked, { warmup: 1, measure: 3, resourceIters: 1 });
  for (const f of FORMS) {
    assert.equal(res.forms[f].evaluated, true);
    assert.equal(res.forms[f].samples.n, 3, `${f} must carry exactly the measured samples`);
    assert.equal(res.forms[f].semantics.stable, true);
    assert.equal(res.forms[f].semantics.hash, res.forms.direct.semantics.hash);
  }
  assert.equal(res.decision.scope, "call-site");
  assert.ok(CANDIDATE_MIN_IMPROVEMENT > 0);
  assert.equal(res.fixture.directEligible, true);
});

test("measureSite: direct-ineligible argv leaves the direct form NOT-EVALUATED with a reason", () => {
  const def = {
    id: "unit-pipe", carrier: "fan-in-step-trace", stage: "shell", currentForm: "bash",
    productionSource: "test", argv: () => ["printf", "a", "|", "cat"], directEligible: false,
    workload: "unit", note: "unit",
  };
  const ranked = { id: "unit-pipe", carrier: "fan-in-step-trace", stage: "shell", n: 1, cumulativeMs: 1, meanMs: 1, inProcess: false, registry: true, timable: true, reason: null };
  const res = measureSite(def, { root: CWD, repo: CWD, head: "HEAD", scriptsDir: CWD }, ranked, { warmup: 1, measure: 2, resourceIters: 1 });
  assert.equal(res.forms.direct.evaluated, false);
  assert.match(res.forms.direct.notEvaluatedReason, /direct-exec-undefined/);
  assert.equal(res.forms.bash.evaluated, true);
});

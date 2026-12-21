#!/usr/bin/env node
// recompute-ac1.mjs — AC1 of task gap-report-map-call-output-reliability.
//
// Recomputes, from the PRODUCTION carrier (`.quay/reports/runs/*/run.json` → `modelCalls[]`), the
// map-attempt aggregate the finding quotes: 65 attempts / 14 failures / 21.5%, and the four failure
// shapes 6 / 3 / 3 / 2. ⛔ Nothing here is a fixture: every number is read off a real run manifest.
//
// Predicate (the finding's own): `kind === "map" && status !== "reused"`.
//
// SCOPE (see corpus.mjs): by default the three runs the finding names — so the quoted numbers stay
// reproducible after the carrier grows. `--all` re-reads every run in the carrier and reports the
// CURRENT aggregate (printed, never asserted: it moves with every real run by design).
//
// Usage:
//   node recompute-ac1.mjs [--runs <dir>] [--all] [--json]
//   --runs  the reports/runs directory to read (default: the main checkout's production carrier)

import path from "node:path";
import { loadMapAttempts, summarize, CORPUS_RUN_IDS } from "./corpus.mjs";

const MAIN = "/data/home/yale/work/quay";
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const RUNS = path.resolve(arg("--runs", path.join(MAIN, ".quay", "reports", "runs")));
const ALL = process.argv.includes("--all");
const JSON_OUT = process.argv.includes("--json");

/** Four shapes, keyed by (terminal, reason-prefix). The reason prefix is the verbatim leading
 *  clause the host/adapter writes; ⛔ it is not a new classification, it is the recorded one. */
const SHAPES = [
  { id: "SCHEMA_INVALID/no-claims-array", terminal: "SCHEMA_INVALID", reason: /^the payload has no `claims` array$/ },
  { id: "TIMEOUT/spawn-timeout", terminal: "TIMEOUT", reason: /^spawn timeout after \d+ms \(SIGKILL\)/ },
  { id: "PAYLOAD_UNPARSEABLE/json-does-not-parse", terminal: "PAYLOAD_UNPARSEABLE", reason: /^the JSON object does not parse/ },
  { id: "CITATION_UNKNOWN/unitId-not-named", terminal: "CITATION_UNKNOWN", reason: /^unitId .* is not an id this request named$/ },
];

const { scope, attempts, perRun, missing } = loadMapAttempts(RUNS, { all: ALL });
const { total, failed, failureRatePct, failedAttempts: failedCalls } = summarize(attempts);

const shapes = SHAPES.map((shape) => {
  const hits = failedCalls.filter((c) => c.terminal === shape.terminal && shape.reason.test(String(c.reason ?? "")));
  return {
    shape: shape.id,
    n: hits.length,
    promptChars: hits.length === 0 ? null : { min: Math.min(...hits.map((c) => c.promptChars)), max: Math.max(...hits.map((c) => c.promptChars)) },
    wallMs: hits.length === 0 ? null : { min: Math.min(...hits.map((c) => c.wallMs)), max: Math.max(...hits.map((c) => c.wallMs)) },
    actualTokens: hits.map((c) => c.actualTokens),
    calls: hits.map((c) => `${c.runId}:${c.callId}#${c.attempt}`),
    reasons: [...new Set(hits.map((c) => String(c.reason ?? "")))].slice(0, 3),
  };
});

const unmatched = failedCalls.filter((c) => !SHAPES.some((s) => s.terminal === c.terminal && s.reason.test(String(c.reason ?? ""))));

const reading = { carrier: RUNS, scope, corpusRunIds: scope === "corpus" ? CORPUS_RUN_IDS : null, missing, predicate: 'kind === "map" && status !== "reused"', total, failed, failureRatePct, perRun, shapes, unmatchedFailed: unmatched.map((c) => ({ runId: c.runId, callId: c.callId, attempt: c.attempt, terminal: c.terminal, reason: c.reason })) };

if (JSON_OUT) {
  process.stdout.write(JSON.stringify(reading, null, 2) + "\n");
} else {
  console.log(`carrier: ${RUNS}   scope: ${scope}${scope === "corpus" ? ` (${CORPUS_RUN_IDS.join(", ")})` : " (every run in the carrier)"}`);
  console.log(`predicate: ${reading.predicate}\n`);
  console.log("| runId | phase | map attempts | ok | fail | failure rate |");
  console.log("|---|---|---|---|---|---|");
  for (const r of perRun) console.log(`| \`${r.runId}\` | ${r.phase} | ${r.attempts} | ${r.ok} | ${r.fail} | ${((r.fail / r.attempts) * 100).toFixed(0)}% |`);
  console.log(`\nTOTAL: ${total} map attempts, ${failed} failed, ${failureRatePct}% failure rate\n`);
  console.log("| shape | n | promptChars | wallMs | actualTokens |");
  console.log("|---|---|---|---|---|");
  for (const s of shapes) console.log(`| \`${s.shape}\` | ${s.n} | ${s.promptChars ? `${s.promptChars.min} – ${s.promptChars.max}` : "—"} | ${s.wallMs ? `${s.wallMs.min} – ${s.wallMs.max}` : "—"} | ${s.actualTokens.slice(0, 3).join(", ")} |`);
  console.log(`\nshape counts: ${shapes.map((s) => s.n).join(" / ")}  (sum ${shapes.reduce((a, s) => a + s.n, 0)}; unmatched ${unmatched.length})`);
  for (const s of shapes) console.log(`\n${s.shape}\n  calls: ${s.calls.join(", ")}\n  reason: ${s.reasons[0]}`);
  if (unmatched.length > 0) console.log(`\nunmatched failures (terminal not among the finding's four):\n  ${unmatched.map((c) => `${c.runId}:${c.callId}#${c.attempt} ${c.terminal}: ${String(c.reason ?? "").slice(0, 120)}`).join("\n  ")}`);
}

// ── the claim is the SHAPE OF THE READING, so assert it (a script that prints 14/65 without
// checking it would keep printing after the carrier changed) ──────────────────────────────────
if (missing.length > 0) {
  process.stderr.write(`\nAC1 NOT EVALUATED: corpus run(s) absent from ${RUNS}: ${missing.join(", ")} (⛔ an absent carrier is not "zero failures")\n`);
  process.exitCode = 3;
} else if (scope === "all") {
  // The whole-carrier reading moves with every new run, so it is REPORTED, not asserted. Its own
  // internal consistency is still checked: every failure is attributed to a shape or named.
  console.log(`\nscope=all: ${failed}/${total} failed today (not asserted — the carrier grows with every real run).`);
  if (unmatched.length > 0) console.log(`  ${unmatched.length} failure(s) outside the finding's four shapes (named above).`);
} else {
  const expect = { total: 65, failed: 14, rate: 21.5, shapes: [6, 3, 3, 2] };
  const ok =
    total === expect.total &&
    failed === expect.failed &&
    failureRatePct === expect.rate &&
    shapes.every((s, i) => s.n === expect.shapes[i]) &&
    unmatched.length === 0;
  if (!ok) {
    process.stderr.write(`\nAC1 READING MOVED: expected ${JSON.stringify(expect)}, got total=${total} failed=${failed} rate=${failureRatePct} shapes=${JSON.stringify(shapes.map((s) => s.n))} unmatched=${unmatched.length}\n`);
    process.exitCode = 1;
  } else {
    console.log("\nAC1 OK: 65 / 14 / 21.5% and shapes 6 / 3 / 3 / 2 recomputed from the production carrier.");
  }
}

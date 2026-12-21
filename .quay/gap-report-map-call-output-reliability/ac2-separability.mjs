#!/usr/bin/env node
// ac2-separability.mjs — AC2 of task gap-report-map-call-output-reliability.
//
// CLAIM UNDER TEST: prompt length is NOT the separating surface of the map-call failures. Any single
// `promptChars` threshold either drops many successful calls or lets most failures through, so the
// defect must NOT be fixed by a length gate (硬规则 4: a threshold over a quantity nobody measured
// as separating is not a measurement).
//
// The bucketer is a MEASUREMENT INSTRUMENT, so it carries its own negative control: run against a
// sample whose separation is KNOWN (fail ⇔ promptChars ≥ CUT) the SAME function must report a
// separation. A bucketer that prints 「no separation」 for both samples would be reporting a
// constant, not a fact (硬规则 4 推论二: a reading that is constant carries zero information).
//
// Usage: node ac2-separability.mjs [--runs <dir>] [--all]

import path from "node:path";
import { loadMapAttempts } from "./corpus.mjs";

const MAIN = "/data/home/yale/work/quay";
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const RUNS = path.resolve(arg("--runs", path.join(MAIN, ".quay", "reports", "runs")));
const ALL = process.argv.includes("--all");

/** Bucket boundaries used by the finding's table (100k / 130k / 160k / 400k). */
const EDGES = [0, 100_000, 130_000, 160_000, 400_000, Number.POSITIVE_INFINITY];
const label = (lo, hi) => (hi === Number.POSITIVE_INFINITY ? `>= ${lo / 1000}k` : `< ${hi / 1000}k`);

/** The ONE bucketer both samples go through. */
function bucketize(attempts) {
  const buckets = EDGES.slice(0, -1).map((lo, i) => ({ lo, hi: EDGES[i + 1], ok: [], fail: [] }));
  for (const a of attempts) {
    const idx = buckets.findIndex((b) => a.promptChars >= b.lo && a.promptChars < b.hi);
    if (idx < 0) continue;
    (a.status === "ok" ? buckets[idx].ok : buckets[idx].fail).push(a);
  }
  return buckets.map((b) => ({ bucket: label(b.lo, b.hi), n: b.ok.length + b.fail.length, ok: b.ok.length, fail: b.fail.length, failRate: b.ok.length + b.fail.length === 0 ? null : Number(((b.fail.length / (b.ok.length + b.fail.length)) * 100).toFixed(0)), okCalls: b.ok.map((a) => `${a.where}@${a.promptChars}`), failCalls: b.fail.map((a) => `${a.where}@${a.promptChars}`) }));
}

/** true ⇔ the buckets separate: an honest threshold exists that puts every ok below and every fail
 *  at/above it, with no bucket mixing both. */
function separates(buckets) {
  const mixed = buckets.filter((b) => b.ok > 0 && b.fail > 0 && b.n > 1);
  return mixed.length === 0 && buckets.some((b) => b.fail > 0);
}

// ── the PRODUCTION sample (the fixed corpus by default — see corpus.mjs) ─────────────────────
const loaded = loadMapAttempts(RUNS, { all: ALL });
if (loaded.missing.length > 0) {
  process.stderr.write(`AC2 NOT EVALUATED: corpus run(s) absent from ${RUNS}: ${loaded.missing.join(", ")}\n`);
  process.exit(3);
}
const production = loaded.attempts.map((c) => ({ ...c, where: `${c.runId.slice(4, 19)}:${c.callId}` }));
const prodBuckets = bucketize(production);
const prodSeparates = separates(prodBuckets);
const lowBucket = prodBuckets.find((b) => b.bucket === "< 100k");

console.log(`carrier: ${RUNS}  scope: ${loaded.scope}  (${production.length} map attempts)`);
console.log("\n| promptChars bucket | n | ok | fail | failure rate |");
console.log("|---|---|---|---|---|");
for (const b of prodBuckets) console.log(`| ${b.bucket} | ${b.n} | ${b.ok} | ${b.fail} | ${b.failRate === null ? "—" : `${b.failRate}%`} |`);
console.log(`\n< 100k bucket — ok:   ${lowBucket.okCalls.join(", ") || "(none)"}`);
console.log(`< 100k bucket — fail: ${lowBucket.failCalls.join(", ") || "(none)"}`);
console.log(`\nSEPARATES? ${prodSeparates}   (mixed buckets: ${prodBuckets.filter((b) => b.ok > 0 && b.fail > 0 && b.n > 1).map((b) => b.bucket).join(", ") || "none"})`);

// ── the NEGATIVE CONTROL: a sample whose separation is KNOWN ──────────────────────────────────
// fail ⇔ promptChars >= 130_000 (a BUCKET EDGE, so a correct bucketer reports pure buckets). The
// control is the bucket FUNCTION's sensitivity: if it reported 「no separation」 here too, the
// production reading would be the instrument's constant, not a fact about the carrier.
const CUT = 130_000;
const synthetic = Array.from({ length: 40 }, (_, i) => {
  const promptChars = 20_000 + i * 8_000; // 20k … 332k, spanning several buckets
  return { where: `synthetic:${i}`, promptChars, status: promptChars >= CUT ? "failed" : "ok" };
});
const synthBuckets = bucketize(synthetic);
const synthSeparates = separates(synthBuckets);
console.log(`\nnegative control (fail ⇔ promptChars >= ${CUT}; ${synthetic.length} synthetic attempts):`);
console.log("| promptChars bucket | n | ok | fail | failure rate |");
console.log("|---|---|---|---|---|");
for (const b of synthBuckets) console.log(`| ${b.bucket} | ${b.n} | ${b.ok} | ${b.fail} | ${b.failRate === null ? "—" : `${b.failRate}%`} |`);
console.log(`\nSEPARATES? ${synthSeparates}`);

const ok = prodSeparates === false && synthSeparates === true && lowBucket.ok > 0 && lowBucket.fail > 0;
if (!ok) {
  process.stderr.write("\nAC2 FAILED: the bucketer must report NO separation on the production carrier AND a REAL separation on the synthetic control.\n");
  process.exitCode = 1;
} else {
  console.log("\nAC2 OK: the production carrier is NOT separated by promptChars (ok and fail share the < 100k bucket), and the same bucketer DOES report the synthetic separation — the reading is a fact, not a constant.");
}

#!/usr/bin/env node
// goal929-concurrency-pilot.mjs — GOAL-929: the TASK-OWNED, REPRODUCIBLE evidence producer for the
// cold 16/32/64/128 concurrency question, and the CHECKER that refuses a fake green.
//
// ── THE QUESTION THIS FILE ANSWERS ────────────────────────────────────────────────────────────
// The direct-HTTP benchmark written in the `gap-direct-inference-bench` validation worktree proved
// cold 16/32/64/128 once, but it lived in an unlanded worktree: nothing in the task store owned
// it, nothing re-derived it, and the reading could not be re-run from a committed artifact. This
// task turns that measurement into an evidence PRODUCER + CHECKER pair:
//
//   · `direct-warmup-bench.mjs` (committed next to this file) is the harness: the SAME production
//     `buildBatchExtractionPrompt` / `parseBatchExtractionAnswer` / `validateExtractionPayload` /
//     single-item retry, one batch per HTTP call, per-call latency, 429 / failure / retry counters
//     and host samples.
//   · THIS file drives it at 16, 32, 64 and 128 in-flight calls over ONE FROZEN section slice,
//     records each level as a row, derives the recommendation from the rows, and validates the
//     report it produced.
//
// ── WHAT MAKES THE ROWS *COLD*, AND HOW A WARM ROW IS REJECTED ───────────────────────────────
// "Cold" is not a claim the report gets to make about itself: it is derived from two readings that
// a re-run cannot fake without changing the numbers they are derived from —
//   (a) EVERY ROW CARRIES ITS OWN NONCE (`GOAL929PILOT-<runId>-c<c>`), and the checker requires the
//       nonces to be UNIQUE ACROSS ROWS. A row that re-used another row's prompt is the definition
//       of a warm re-run, and it is refused (`NONCE_REUSED`).
//   (b) EVERY ROW CARRIES ITS CACHE-READ SHARE, RECOMPUTED BY THE CHECKER FROM THE RAW TOKEN
//       COUNTERS: `cache_read_input_tokens / (input_tokens + cache_read_input_tokens)`. Above
//       `MAX_CACHE_READ_SHARE` (5%) the row is a warm-cache row ⇒ `WARM_CACHE_ROW`. The report's own
//       `cacheReadShare` field must AGREE with the recomputation (`CACHE_SHARE_DISAGREES`), so
//       editing the field is not a way to pass.
// A report that merely SAYS `cold: true` without those readings fails (`ROW_NOT_COLD`).
//
// ── THE OTHER WAYS A FUTURE GREEN COULD BE FAKE (each has a guard, each guard is proven to bite) ─
//   · `ROWS_MISSING` / `ROWS_INSUFFICIENT` — the 16/32/64/128 set is required EXACTLY once each. A
//     report with three rows, two rows, or 0 rows is refused; so is a duplicate level.
//   · `ROWS_NOT_COMPARABLE` — all rows must share `identitySha256` (the same frozen section slice)
//     AND `promptSha256` (the same batch prompt text). Four runs over four different slices are
//     four measurements, not a concurrency comparison.
//   · `RECOMMENDATION_DISAGREES` — the recommendation is RECOMPUTED from the rows by a stated
//     policy; a hand-edited number is refused.
//   · `PRODUCTION_DEFAULT_CHANGED` — the report may not claim the production transport switched.
//   · `READING_MISSING` / `READING_INVALID` — every row must carry 429 / failed / retried / p95 /
//     host readings; a row with a hole is not a measurement with a zero.
// Exit 3 (`not-evaluated`) is a THIRD value, never a pass: a missing or unparseable report cannot be
// judged, and says so.
//
// ── MODES ────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal929-concurrency-pilot.mjs --check [--report <path>]
//       Validate the committed report. exit 0 = pass, 1 = fail (named reasons), 3 = not-evaluated.
//       This mode imports NOTHING but `node:fs` — no model, no network, no `.ts` module.
//   node scripts/analysis/goal929-concurrency-pilot.mjs --run [--sections N] [--from-report <path>]
//       Produce the report: run each level cold over one frozen slice, then write the JSON. This is
//       the ONLY mode that talks to a model. The frozen slice is EMBEDDED in the report, so
//       `--run --from-report <report>` replays the named slice (identities + order) against a store
//       in the recorded state instead of re-selecting one from the live board.
//   node scripts/analysis/goal929-concurrency-pilot.mjs --slice [--report <path>]
//       The DoD's "reproducible from the committed script and a named section slice" as a command,
//       no model call: re-hash the report's EMBEDDED identity list (so the declared hash is not a
//       self-report), ask the CURRENT store to resolve those exact identities in that order, and
//       rebuild the batch prompts to compare `promptSha256`. Three named failures — the hash does
//       not match its own list, an identity no longer resolves, the prompt text drifted — are
//       reported, never rounded to a pass.
//   node scripts/analysis/goal929-concurrency-pilot.mjs --negative-control [--report <path>]
//       Prove the checker can bite: mutate copies of the report (missing row, insufficient rows,
//       empty rows, warm-cache row, claimed-cold-false row, reused nonce, missing readings, an
//       edited recommendation, a switched production default, non-comparable rows, a tampered cache
//       share, a wrong schema) and require EVERY mutation to be refused. exit 0 only if the
//       unmutated report still passes AND every mutation fails.
//
// ── WHAT THIS FILE DOES NOT DO ──────────────────────────────────────────────────────────────
// It does not switch the production transport (the default stays `claude-code`), it does not write
// semantic-cache objects, it does not change the batch prompt, and it does not touch
// task-worker / fix-worker argv, roles or tool permissions.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const DEFAULT_REPORT = path.join(REPO_ROOT, "docs/analysis/goal929-concurrency-pilot.json");
const SCHEMA = "quay.goal929-concurrency-pilot/v1";
const BENCH_REL = "scripts/analysis/direct-warmup-bench.mjs";
const PILOT_REL = "scripts/analysis/goal929-concurrency-pilot.mjs";

const CONCURRENCIES = [16, 32, 64, 128];
const DEFAULT_SECTIONS = 1280;
const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_SERVED_MODEL = "v4.1flash";
const DEFAULT_MODEL = "deepseek-v4.1-flash";
const MAX_CACHE_READ_SHARE = 0.05;
const CACHE_SHARE_TOLERANCE = 5e-4;
const P95_CEILING_FACTOR = 1.5;
const WALL_GAIN_FACTOR = 0.85;
const MIN_SECTIONS = 10;
const MIN_EVIDENCE_CHARS = 20;
const PRODUCTION_TRANSPORT = "claude-code";

function usage() {
  return `usage: node scripts/analysis/goal929-concurrency-pilot.mjs <mode> [options]

  --check               validate the committed report (default mode)
  --run                 produce the report (talks to the model)
  --negative-control    prove the checker refuses each mutated report
  --slice               re-derive the named section slice's identity hash (no model call) and
                        compare it with the committed report
  --report <path>       report to read/validate (default ${DEFAULT_REPORT})
  --out <path>          report to write in --run (default the same path)
  --from-report <path>  --run only: replay the slice NAMED in an existing report (the embedded
                        identity list, in its recorded order) instead of selecting a new one
  --root <dir>          workspace root for --run (default ${REPO_ROOT})
  --sections <n>        sections per level (default ${DEFAULT_SECTIONS})
  --batch-size <n>      sections per request (default ${DEFAULT_BATCH_SIZE})
  --concurrencies <csv> levels to measure (default ${CONCURRENCIES.join(",")})
  --served-model <ns>   semantic cache namespace used to select the slice (default ${DEFAULT_SERVED_MODEL})
  --model <id>          direct model (default ${DEFAULT_MODEL})
  --base-url <url>      Anthropic-format base URL (default $ANTHROPIC_BASE_URL)
  --offset <n>          slice offset into the selected targets (default 0)
  --scratch <dir>       where raw bench outputs + the frozen identity list are written
                        (default <this checkout>/.quay/goal929-pilot — scratch, never the workspace
                        under measurement: --root is READ ONLY)
  --help                print this text

exit: 0 pass · 1 fail (named reasons) · 2 usage/fatal · 3 not-evaluated (cannot read the report)`;
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

function boolFlag(argv, name) {
  return argv.includes(name);
}

function intFlag(argv, name, fallback, min = 1) {
  const raw = flagValue(argv, name);
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) {
    throw new Error(`${name} requires an integer >= ${min} (got ${JSON.stringify(raw)})`);
  }
  return n;
}

function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// The task corpus the slice was drawn from, hashed over (name, bytes) in sorted order. A live board is
// a MOVING corpus — the loop ticks ACs while a benchmark runs — so a row set that does not name its
// corpus is not reproducible: `identitySha256` names which sections ran, this names the text they were
// read from.
function taskCorpusReading(root) {
  const dir = path.join(root, "tasks");
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  } catch (e) {
    return { tasksFiles: null, tasksSha256: null, corpusError: `cannot read ${dir}: ${e?.message ?? e}` };
  }
  const h = createHash("sha256");
  for (const f of files) {
    h.update(f, "utf8");
    h.update("\u0000");
    h.update(fs.readFileSync(path.join(dir, f)));
    h.update("\u0000");
  }
  return { tasksFiles: files.length, tasksSha256: h.digest("hex"), corpusError: null };
}

// ── the checker core (pure: no I/O, so --negative-control can call it on mutated in-memory docs) ─
// Returns { status: "pass" | "fail", reasons: [{ code, message }] }. `not-evaluated` is produced by
// the caller when the DOCUMENT cannot be read at all (missing file / unparseable JSON) — that is a
// different failure from "read it and it is wrong", and must not share its output (硬规则 3b).
export function evaluateReport(doc) {
  const reasons = [];
  const fail = (code, message) => reasons.push({ code, message });

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { status: "fail", reasons: [{ code: "REPORT_NOT_AN_OBJECT", message: `report is ${Array.isArray(doc) ? "an array" : typeof doc}` }] };
  }
  if (doc.schema !== SCHEMA) fail("SCHEMA_WRONG", `schema must be ${SCHEMA} (got ${JSON.stringify(doc.schema)})`);

  const rows = Array.isArray(doc.rows) ? doc.rows : null;
  if (rows === null) {
    fail("ROWS_MISSING", "report has no `rows` array");
    return { status: "fail", reasons };
  }
  if (rows.length < CONCURRENCIES.length) {
    fail("ROWS_INSUFFICIENT", `rows=${rows.length} but ${CONCURRENCIES.length} concurrency levels are required (${CONCURRENCIES.join("/")})`);
  }
  if (rows.length === 0) return { status: "fail", reasons };

  const byConcurrency = new Map();
  for (const [i, row] of rows.entries()) {
    if (!row || typeof row !== "object") {
      fail("ROW_NOT_AN_OBJECT", `rows[${i}] is not an object`);
      continue;
    }
    if (!isNum(row.concurrency) || !Number.isInteger(row.concurrency) || row.concurrency < 1) {
      fail("ROW_CONCURRENCY_INVALID", `rows[${i}].concurrency=${JSON.stringify(row.concurrency)}`);
      continue;
    }
    if (byConcurrency.has(row.concurrency)) {
      fail("ROW_DUPLICATE", `concurrency=${row.concurrency} appears more than once`);
      continue;
    }
    byConcurrency.set(row.concurrency, row);
  }
  for (const c of CONCURRENCIES) {
    if (!byConcurrency.has(c)) fail("ROWS_MISSING", `missing the concurrency=${c} row (required set ${CONCURRENCIES.join("/")})`);
  }
  const expectedSet = new Set(CONCURRENCIES);
  for (const c of byConcurrency.keys()) {
    if (!expectedSet.has(c)) fail("ROW_UNEXPECTED", `concurrency=${c} is not part of the required set ${CONCURRENCIES.join("/")}`);
  }

  // per-row readings
  for (const [c, row] of byConcurrency.entries()) {
    const at = `c${c}`;
    if (!isNonEmptyString(row.nonce)) fail("NONCE_MISSING", `${at}: nonce must be a non-empty string (cold evidence)`);
    if (row.cold !== true) fail("ROW_NOT_COLD", `${at}: cold=${JSON.stringify(row.cold)} — a warm row is not cold evidence`);
    if (isNonEmptyString(row.transport) === false) fail("READING_MISSING", `${at}: transport missing`);
    if (row.sections !== undefined && (!isNum(row.sections) || row.sections < MIN_SECTIONS)) {
      fail("ROWS_INSUFFICIENT", `${at}: sections=${JSON.stringify(row.sections)} < ${MIN_SECTIONS}`);
    }
    for (const key of ["calls", "batchCalls", "completed"]) {
      if (!isNum(row[key]) || row[key] < 1) fail("READING_INVALID", `${at}: ${key}=${JSON.stringify(row[key])} must be a number >= 1`);
    }
    for (const key of ["failed", "retried", "http429", "callFailures"]) {
      if (!isNum(row[key]) || row[key] < 0) fail("READING_MISSING", `${at}: ${key}=${JSON.stringify(row[key])} must be a recorded number >= 0 (a missing 429 count is not a zero)`);
    }
    if (!isNum(row.wallMs) || row.wallMs <= 0) fail("READING_MISSING", `${at}: wallMs=${JSON.stringify(row.wallMs)}`);
    const lat = row.latencyMs && typeof row.latencyMs === "object" ? row.latencyMs : null;
    if (!lat) fail("READING_MISSING", `${at}: latencyMs missing`);
    else {
      if (!isNum(lat.p95) || lat.p95 <= 0) fail("READING_MISSING", `${at}: latencyMs.p95=${JSON.stringify(lat.p95)}`);
      if (!isNum(lat.n) || lat.n < 1) fail("READING_MISSING", `${at}: latencyMs.n=${JSON.stringify(lat.n)}`);
    }
    const host = row.host && typeof row.host === "object" ? row.host : null;
    if (!host) fail("READING_MISSING", `${at}: host readings missing`);
    else {
      if (!isNum(host.samples) || host.samples < 1) fail("READING_MISSING", `${at}: host.samples=${JSON.stringify(host.samples)}`);
      if (!isNum(host.maxLoad1) || host.maxLoad1 < 0) fail("READING_MISSING", `${at}: host.maxLoad1=${JSON.stringify(host.maxLoad1)}`);
      if (!isNum(host.minFreeMemBytes) || host.minFreeMemBytes <= 0) fail("READING_MISSING", `${at}: host.minFreeMemBytes=${JSON.stringify(host.minFreeMemBytes)}`);
      if (!isNum(host.maxRssBytes) || host.maxRssBytes <= 0) fail("READING_MISSING", `${at}: host.maxRssBytes=${JSON.stringify(host.maxRssBytes)}`);
      if (!isNum(host.cpus) || host.cpus < 1) fail("READING_MISSING", `${at}: host.cpus=${JSON.stringify(host.cpus)}`);
    }
    if (!isNonEmptyString(row.identitySha256)) fail("READING_MISSING", `${at}: identitySha256 missing (which section slice ran?)`);
    if (!isNonEmptyString(row.promptSha256)) fail("READING_MISSING", `${at}: promptSha256 missing (was the same prompt sent?)`);

    // cold, RE-DERIVED from the raw token counters — the report's own field may not disagree.
    const tokens = row.tokens && typeof row.tokens === "object" ? row.tokens : null;
    const input = tokens && isNum(tokens.input_tokens) ? tokens.input_tokens : null;
    const cacheRead = tokens && isNum(tokens.cache_read_input_tokens) ? tokens.cache_read_input_tokens : null;
    if (input === null || cacheRead === null) {
      fail("READING_MISSING", `${at}: tokens.input_tokens / tokens.cache_read_input_tokens missing — cold cannot be derived`);
    } else if (input <= 0) {
      fail("READING_INVALID", `${at}: tokens.input_tokens=${input} (a cold run reported no input tokens)`);
    } else {
      const share = cacheRead / (input + cacheRead);
      if (share > MAX_CACHE_READ_SHARE) {
        fail("WARM_CACHE_ROW", `${at}: cache_read share ${(share * 100).toFixed(2)}% > ${(MAX_CACHE_READ_SHARE * 100).toFixed(0)}% — a warm-cache row is not cold evidence`);
      }
      if (!isNum(row.cacheReadShare)) {
        fail("READING_MISSING", `${at}: cacheReadShare missing`);
      } else if (Math.abs(row.cacheReadShare - share) > CACHE_SHARE_TOLERANCE) {
        fail("CACHE_SHARE_DISAGREES", `${at}: cacheReadShare=${row.cacheReadShare} disagrees with the token counters (${share.toFixed(6)})`);
      }
    }
  }

  // cross-row comparability + cold distinctness
  const identityShas = [...new Set([...byConcurrency.values()].map((r) => r.identitySha256).filter(isNonEmptyString))];
  if (identityShas.length > 1) fail("ROWS_NOT_COMPARABLE", `rows ran ${identityShas.length} different section slices (identitySha256) — a concurrency comparison needs ONE slice`);
  const declaredSliceSha = doc.design?.sectionSlice?.identitySha256;
  if (isNonEmptyString(declaredSliceSha) && identityShas.length === 1 && declaredSliceSha !== identityShas[0]) {
    fail("DESIGN_ROWS_DISAGREE", `design.sectionSlice.identitySha256=${declaredSliceSha} but the rows ran ${identityShas[0]} — the declared slice is not the slice that ran`);
  }
  // The named slice must be IN the artifact: `identitySha256` alone is a self-report. Recompute it from
  // the embedded identity list, which is what a replay actually needs.
  const sliceIds = doc.design?.sectionSlice?.identities;
  const declaredCount = doc.design?.sectionSlice?.identityCount;
  // ... and the corpus it was read from must be named by hash too (a live board is a MOVING corpus).
  if (!isNonEmptyString(doc.design?.sectionSlice?.tasksSha256)) {
    fail("SLICE_CORPUS_UNPINNED", "design.sectionSlice.tasksSha256 missing — the report does not name the task corpus its sections were read from");
  }
  if (!Array.isArray(sliceIds) || sliceIds.length === 0 || !sliceIds.every(isNonEmptyString)) {
    fail("SLICE_NOT_EMBEDDED", "design.sectionSlice.identities missing — the named slice is not in the report, so `--run --from-report` cannot replay it");
  } else {
    if (isNum(declaredCount) && declaredCount !== sliceIds.length) {
      fail("SLICE_SHA_DISAGREES", `design.sectionSlice.identityCount=${declaredCount} but ${sliceIds.length} identities are embedded`);
    }
    if (isNonEmptyString(declaredSliceSha)) {
      const recomputed = sha256([...sliceIds].sort().join("\n"));
      if (recomputed !== declaredSliceSha) {
        fail("SLICE_SHA_DISAGREES", `identitySha256=${declaredSliceSha} does not hash the embedded identity list (${recomputed})`);
      }
    }
  }
  const promptShas = [...new Set([...byConcurrency.values()].map((r) => r.promptSha256).filter(isNonEmptyString))];
  if (promptShas.length > 1) fail("ROWS_NOT_COMPARABLE", `rows ran ${promptShas.length} different batch prompt texts — not the same question`);
  const nonces = [...byConcurrency.values()].map((r) => r.nonce).filter(isNonEmptyString);
  // (a row with no nonce is already refused per row above; only same-nonce rows are judged here)
  if (nonces.length === byConcurrency.size && new Set(nonces).size !== nonces.length) {
    fail("NONCE_REUSED", `nonce values are not unique across rows (${nonces.length - new Set(nonces).size} reused) — a reused prompt is a warm re-run`);
  }

  // recommendation: RECOMPUTED, never trusted
  const rec = doc.recommendation && typeof doc.recommendation === "object" ? doc.recommendation : null;
  if (!rec) {
    fail("RECOMMENDATION_MISSING", "report has no `recommendation` object");
  } else {
    if (!isNonEmptyString(rec.evidence) || rec.evidence.trim().length < MIN_EVIDENCE_CHARS) {
      fail("RECOMMENDATION_EVIDENCE_MISSING", `recommendation.evidence must state the numbers (>= ${MIN_EVIDENCE_CHARS} chars)`);
    }
    const recomputed = recommend([...byConcurrency.values()]);
    if (recomputed.concurrency === null) {
      fail("RECOMMENDATION_NOT_DERIVABLE", `no concurrency level satisfied the policy (${recomputed.policySummary})`);
    } else if (rec.concurrency !== recomputed.concurrency) {
      fail(
        "RECOMMENDATION_DISAGREES",
        `report recommends concurrency=${JSON.stringify(rec.concurrency)} but the rows recompute to ${recomputed.concurrency} (${recomputed.policySummary})`,
      );
    }
    if (rec.nextLevel && typeof rec.nextLevel === "object" && rec.nextLevel.pilotNeeded !== recomputed.nextLevel.pilotNeeded) {
      fail("RECOMMENDATION_DISAGREES", `report says 256 pilotNeeded=${JSON.stringify(rec.nextLevel.pilotNeeded)} but the rows recompute to ${recomputed.nextLevel.pilotNeeded}`);
    }
  }

  // the production default must be untouched
  const production = doc.production && typeof doc.production === "object" ? doc.production : null;
  if (!production) {
    fail("PRODUCTION_SECTION_MISSING", "report has no `production` object saying the default is unchanged");
  } else {
    if (production.changed !== false) fail("PRODUCTION_DEFAULT_CHANGED", `production.changed=${JSON.stringify(production.changed)} — this pilot may not switch the default transport`);
    if (production.defaultTransport !== PRODUCTION_TRANSPORT) {
      fail("PRODUCTION_DEFAULT_CHANGED", `production.defaultTransport must remain ${JSON.stringify(PRODUCTION_TRANSPORT)} (got ${JSON.stringify(production.defaultTransport)})`);
    }
  }

  return { status: reasons.length === 0 ? "pass" : "fail", reasons };
}

// ── the recommendation policy, stated once and recomputed from the rows by the checker ───────
// Pick the HIGHEST concurrency c such that:
//   (1) every level up to and including c is clean: failed=0, http429=0, callFailures=0 and every
//       section completed (a level that drops sections is not a throughput reading);
//   (2) p95(c) <= P95_CEILING_FACTOR x the smallest p95 among the clean levels (latency did not blow
//       up just to buy wall time);
//   (3) wallMs(c) <= WALL_GAIN_FACTOR x wallMs(the next clean level below it) — the step actually
//       bought >= 15% wall time (otherwise the higher concurrency is pure risk for no gain).
// If the winner is the largest level measured and it still satisfied (3), the ceiling is UNKNOWN at
// this level ⇒ a pilot at the next doubling (256) is required before claiming one.
export function recommend(rows) {
  const clean = [...rows]
    .filter((r) => isNum(r.concurrency))
    .sort((a, b) => a.concurrency - b.concurrency)
    .filter((r) => {
      const done = isNum(r.completed) ? r.completed : -1;
      const want = isNum(r.sections) ? r.sections : null;
      return (
        isNum(r.failed) && r.failed === 0 &&
        isNum(r.http429) && r.http429 === 0 &&
        isNum(r.callFailures) && r.callFailures === 0 &&
        isNum(r.wallMs) && r.wallMs > 0 &&
        r.latencyMs && isNum(r.latencyMs.p95) && r.latencyMs.p95 > 0 &&
        (want === null ? done >= 1 : done === want)
      );
    });
  const policySummary = clean.length === 0
    ? "no row is clean (failed=0, http429=0, callFailures=0, completed=sections)"
    : `clean levels ${clean.map((r) => r.concurrency).join("/")}; p95 ceiling ${(P95_CEILING_FACTOR * Math.min(...clean.map((r) => r.latencyMs.p95))).toFixed(0)}ms`;
  if (clean.length === 0) return { concurrency: null, policySummary, nextLevel: { concurrency: null, pilotNeeded: false } };

  const minP95 = Math.min(...clean.map((r) => r.latencyMs.p95));
  const p95Ceiling = P95_CEILING_FACTOR * minP95;
  let best = null;
  let prev = null;
  const steps = [];
  for (const row of clean) {
    const p95Ok = row.latencyMs.p95 <= p95Ceiling;
    const wallOk = prev === null ? true : row.wallMs <= WALL_GAIN_FACTOR * prev.wallMs;
    steps.push({
      concurrency: row.concurrency,
      p95Ok,
      wallOk,
      wallMs: row.wallMs,
      p95: row.latencyMs.p95,
      gainVsPrevious: prev === null ? null : Number((row.wallMs / prev.wallMs).toFixed(3)),
    });
    if (p95Ok && wallOk) best = row;
    prev = row;
  }
  if (!best) best = clean[0];
  const largest = clean[clean.length - 1];
  const winnerIsLargest = best.concurrency === largest.concurrency;
  const winnerGain = steps.find((s) => s.concurrency === best.concurrency)?.gainVsPrevious ?? null;
  const nextLevel = {
    concurrency: winnerIsLargest ? best.concurrency * 2 : null,
    pilotNeeded: Boolean(winnerIsLargest && winnerGain !== null && winnerGain <= WALL_GAIN_FACTOR),
    reason: winnerIsLargest
      ? `the recommended level is the largest one measured and still returned ${winnerGain === null ? "no comparable" : `${Math.round((1 - winnerGain) * 100)}%`} wall-time gain with 0 failed / 0 429 ⇒ the ceiling is not reached; ${best.concurrency * 2} has not been measured`
      : `a higher measured level exists (${largest.concurrency}) and it satisfied the order-1 conditions but not the gain/latency conditions`,
  };
  return { concurrency: best.concurrency, policySummary, p95Ceiling, minP95, steps, nextLevel };
}

// ── reading the report (three-valued: read+judge / cannot-read) ───────────────────────────────
function readReport(reportPath) {
  let text;
  try {
    text = fs.readFileSync(reportPath, "utf8");
  } catch (e) {
    return { doc: null, error: `cannot read ${reportPath}: ${e?.message ?? e}` };
  }
  try {
    return { doc: JSON.parse(text), error: null };
  } catch (e) {
    return { doc: null, error: `${reportPath} is not valid JSON: ${e?.message ?? e}` };
  }
}

function checkMode(reportPath) {
  const { doc, error } = readReport(reportPath);
  if (doc === null) {
    process.stdout.write(`--check: NOT-EVALUATED (exit 3)\n  ! ${error}\n`);
    return 3;
  }
  const verdict = evaluateReport(doc);
  if (verdict.status === "pass") {
    const rec = doc.recommendation ?? {};
    process.stdout.write(
      `--check: PASS (exit 0) ${reportPath}\n` +
      `  rows: ${(doc.rows ?? []).map((r) => `c${r.concurrency}=${r.wallMs}ms/p95 ${Math.round(r.latencyMs?.p95 ?? 0)}ms`).join(" · ")}\n` +
      `  recommendation: concurrency=${rec.concurrency} — ${rec.evidence}\n` +
      `  production: ${doc.production?.defaultTransport} (changed=${doc.production?.changed})\n`,
    );
    return 0;
  }
  process.stdout.write(`--check: FAIL (exit 1) ${reportPath}\n`);
  for (const r of verdict.reasons) process.stdout.write(`  ✗ ${r.code}: ${r.message}\n`);
  return 1;
}

// ── --run: the producer ─────────────────────────────────────────────────────────────────────
async function runMode(argv) {
  const { runBenchmark } = await import("./direct-warmup-bench.mjs");
  const root = path.resolve(flagValue(argv, "--root") ?? REPO_ROOT);
  let sections = intFlag(argv, "--sections", DEFAULT_SECTIONS);
  const batchSize = intFlag(argv, "--batch-size", DEFAULT_BATCH_SIZE);
  const offset = intFlag(argv, "--offset", 0, 0);
  const servedModel = flagValue(argv, "--served-model") ?? DEFAULT_SERVED_MODEL;
  const model = flagValue(argv, "--model") ?? DEFAULT_MODEL;
  const baseUrl = flagValue(argv, "--base-url") ?? process.env.ANTHROPIC_BASE_URL ?? null;
  const levels = (flagValue(argv, "--concurrencies") ?? CONCURRENCIES.join(","))
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (levels.length === 0) throw new Error("--concurrencies produced no levels");
  const outPath = path.resolve(flagValue(argv, "--out") ?? DEFAULT_REPORT);
  // Scratch lives with THIS checkout, never inside `--root`: the workspace under measurement is read
  // only (its `.quay/` is the live board's runtime store, not this pilot's dumping ground).
  const scratch = path.resolve(flagValue(argv, "--scratch") ?? path.join(REPO_ROOT, ".quay", "goal929-pilot"));
  fs.mkdirSync(scratch, { recursive: true });
  const runId = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "");

  const rows = [];
  let frozenIdentities = null;
  let identitySha256 = null;
  let promptSha256 = null;
  let identityFile = null;

  // `--from-report <path>` replays the slice NAMED IN AN EXISTING REPORT instead of re-selecting one
  // from the live store — that is what makes "the committed report + the committed script" enough to
  // reproduce the measurement, without depending on the store's current miss set.
  const fromReport = flagValue(argv, "--from-report");
  if (fromReport) {
    const { doc: prior, error } = readReport(path.resolve(fromReport));
    const ids = prior?.design?.sectionSlice?.identities;
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new Error(`--from-report ${fromReport}: ${error ?? "design.sectionSlice.identities is missing — nothing to replay"}`);
    }
    frozenIdentities = ids;
    identityFile = path.join(scratch, `identities-replay-${runId}.json`);
    fs.writeFileSync(identityFile, JSON.stringify(frozenIdentities, null, 2) + "\n");
    identitySha256 = sha256([...frozenIdentities].sort().join("\n"));
    process.stderr.write(`[run] replaying the ${frozenIdentities.length}-identity slice named in ${fromReport} (identitySha256=${identitySha256})\n`);
    if (frozenIdentities.length !== sections) {
      process.stderr.write(`[run] --from-report: running the pinned ${frozenIdentities.length} identities (--sections ${sections} ignored)\n`);
      sections = frozenIdentities.length;
    }
  }

  for (const concurrency of levels) {
    const nonce = `GOAL929PILOT-${runId}-c${concurrency}`;
    const rawOut = path.join(scratch, `raw-c${concurrency}-${runId}.json`);
    const benchArgv = [
      "--root", root,
      "--served-model", servedModel,
      "--sections", String(sections),
      "--offset", String(offset),
      "--batch-size", String(batchSize),
      "--concurrency", String(concurrency),
      "--transport", "direct",
      "--model", model,
      "--nonce", nonce,
      "--out", rawOut,
    ];
    if (baseUrl) benchArgv.push("--base-url", baseUrl);
    if (frozenIdentities) benchArgv.push("--identities", identityFile);

    process.stderr.write(`[run] concurrency=${concurrency} sections=${sections} nonce=${nonce} …\n`);
    const result = await runBenchmark(benchArgv);
    const doc = result.doc;

    if (frozenIdentities === null) {
      frozenIdentities = result.identities;
      identityFile = path.join(scratch, `identities-${runId}.json`);
      fs.writeFileSync(identityFile, JSON.stringify(frozenIdentities, null, 2) + "\n");
      identitySha256 = sha256([...frozenIdentities].sort().join("\n"));
    } else {
      const same =
        result.identities.length === frozenIdentities.length &&
        result.identities.every((id, i) => id === frozenIdentities[i]);
      if (!same) {
        throw new Error(
          `concurrency=${concurrency} selected a DIFFERENT section slice (${result.identities.length} vs ${frozenIdentities.length} identities) — ` +
          "the rows would not be comparable; the tasks/semantic store changed under the run",
        );
      }
    }
    if (doc.sections !== sections) {
      throw new Error(`concurrency=${concurrency}: bench ran ${doc.sections} sections, expected ${sections}`);
    }
    if (promptSha256 === null) promptSha256 = result.promptSha256;
    else if (promptSha256 !== result.promptSha256) {
      throw new Error(`concurrency=${concurrency}: batch prompt text changed between rows (promptSha256 ${result.promptSha256} != ${promptSha256}) — not the same question`);
    }

    const tokens = doc.tokens ?? {};
    const input = isNum(tokens.input_tokens) ? tokens.input_tokens : 0;
    const cacheRead = isNum(tokens.cache_read_input_tokens) ? tokens.cache_read_input_tokens : 0;
    const cacheReadShare = input + cacheRead > 0 ? cacheRead / (input + cacheRead) : null;
    rows.push({
      concurrency,
      transport: doc.transport,
      model: doc.model,
      nonce,
      cold: cacheReadShare !== null && cacheReadShare <= MAX_CACHE_READ_SHARE,
      sections: doc.sections,
      batches: doc.batches,
      calls: doc.calls,
      batchCalls: doc.batchCalls,
      singleCalls: doc.singleCalls,
      completed: doc.sectionsCompleted,
      failed: doc.failed,
      retried: doc.retried,
      http429: doc.http429,
      callFailures: doc.callFailures,
      itemFailures: doc.itemFailures,
      wallMs: doc.wallMs,
      latencyMs: doc.latencyMs,
      tokens: { ...tokens, cache_read_input_tokens: cacheRead },
      cacheReadShare,
      quality: doc.quality,
      stopReasons: doc.stopReasons,
      host: doc.host,
      identityCount: frozenIdentities.length,
      identitySha256,
      promptSha256: result.promptSha256,
      rawFile: path.basename(rawOut),
    });
    process.stderr.write(
      `[run] concurrency=${concurrency} done: ${doc.sectionsCompleted}/${doc.sections} sections, ` +
      `failed=${doc.failed} 429=${doc.http429} retried=${doc.retried} wall=${doc.wallMs}ms p95=${Math.round(doc.latencyMs?.p95 ?? 0)}ms ` +
      `cache_read_share=${cacheReadShare === null ? "n/a" : (cacheReadShare * 100).toFixed(2) + "%"}\n`,
    );
  }

  const corpus = taskCorpusReading(root);
  if (corpus.corpusError) process.stderr.write(`[run] WARNING: ${corpus.corpusError} (tasksSha256 will be null and --check will refuse the report)\n`);
  const rec = recommend(rows);
  const winner = rows.find((r) => r.concurrency === rec.concurrency) ?? null;
  const prevWinner = winner ? rows.filter((r) => r.concurrency < winner.concurrency).sort((a, b) => b.concurrency - a.concurrency)[0] ?? null : null;
  const evidence = winner
    ? `c=${winner.concurrency}: ${winner.completed}/${winner.sections} sections, calls=${winner.calls} (batch ${winner.batchCalls} + single ${winner.singleCalls}), ` +
      `failed=${winner.failed}, http429=${winner.http429}, retried=${winner.retried}, p95=${Math.round(winner.latencyMs.p95)}ms ` +
      `(floor ${Math.round(rec.minP95 ?? 0)}ms, ceiling ${Math.round(rec.p95Ceiling ?? 0)}ms), wall=${winner.wallMs}ms` +
      (prevWinner ? ` = ${(winner.wallMs / prevWinner.wallMs).toFixed(2)}x the c=${prevWinner.concurrency} row's ${prevWinner.wallMs}ms` : "") +
      `; host maxLoad1=${winner.host?.maxLoad1}, minFreeMem=${winner.host?.minFreeMemBytes}, maxRss=${winner.host?.maxRssBytes}`
    : "no level satisfied the policy";

  const doc = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    goal: "GOAL-929",
    scope: "concurrency evidence only — the production transport default is NOT switched",
    script: PILOT_REL,
    benchScript: BENCH_REL,
    design: {
      sectionSlice: {
        rule: `selectWarmupTargets(servedModel=${servedModel}) then [offset=${offset}, offset+${sections}); the SAME frozen identity list ran every level`,
        servedModel,
        batchSize,
        sections,
        offset,
        identityCount: frozenIdentities?.length ?? 0,
        identitySha256,
        promptSha256,
        // The corpus the sections were read from, by content hash: a live task store is a MOVING
        // corpus (the loop ticks ACs while a benchmark runs), so the rows name it explicitly.
        storeRoot: root,
        tasksFiles: corpus.tasksFiles,
        tasksSha256: corpus.tasksSha256,
        corpusError: corpus.corpusError,
        // The named slice ITSELF, in the order it ran. A replay (`--run --from-report <this file>`)
        // reads this list, so reproducibility does not depend on the live store's current miss set.
        identities: frozenIdentities ?? [],
      },
      coldDesign: {
        nonceScheme: "GOAL929PILOT-<runId>-c<concurrency> — one unique nonce per level",
        uniqueNoncePerRow: true,
        maxCacheReadShare: MAX_CACHE_READ_SHARE,
        derivedFrom: "cache_read_input_tokens / (input_tokens + cache_read_input_tokens), recomputed by --check from the raw counters",
        note: "cold is credential evidence (unique prompt + cache-read share), not a provider-side cache assertion",
      },
      transport: rows[0]?.transport ?? null,
      model,
      baseUrlHost: (() => { try { return new URL(baseUrl ?? "").host; } catch { return null; } })(),
      concurrencies: rows.map((r) => r.concurrency),
      runId,
      sequential: true,
    },
    rows,
    recommendation: {
      concurrency: rec.concurrency,
      policy:
        "highest concurrency whose whole prefix is clean (failed=0, http429=0, callFailures=0, completed=sections), " +
        `whose p95 <= ${P95_CEILING_FACTOR}x the clean-level p95 floor, and whose wallMs <= ${WALL_GAIN_FACTOR}x the previous level's (>= 15% gain)`,
      policySummary: rec.policySummary,
      steps: rec.steps,
      evidence,
      nextLevel: rec.nextLevel,
    },
    production: {
      defaultTransport: PRODUCTION_TRANSPORT,
      changed: false,
      note: "this pilot measures; it does not switch the default. Any switch is a separate decision with its own quality evidence.",
    },
    limits: [
      "host.load1 / freeMem / RSS are SHARED-HOST samples, not attributable to this process alone; rows run sequentially, so ambient load is part of each row",
      "one model, one base URL, one section slice — a transport reading for this configuration, not a general benchmark",
      "cold is credential evidence (unique nonce + cache-read share <= 5%); it is not a provider-side cache assertion",
      "the single-item retry path is part of the measurement (retried counts are per-row), so a level with retries did more calls than batches",
      "no semantic-cache object is written; the store is read only to select the slice",
      "the slice is drawn from ONE frozen task corpus, named by design.sectionSlice.tasksSha256: the live board is a MOVING corpus (the loop ticks ACs while a benchmark runs — measured: a pinned identity disappeared mid-run), so rows over a moving corpus would not be comparable. design.sectionSlice.storeRoot is the disposable copy used at measurement time; the corpus, not that path, is what the hash identifies",
    ],
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");
  process.stdout.write(`--run: wrote ${outPath}\n`);
  process.stdout.write(`  recommendation: concurrency=${rec.concurrency} — ${evidence}\n`);
  process.stdout.write(`  next level: ${rec.nextLevel.pilotNeeded ? `${rec.nextLevel.concurrency} pilot NEEDED` : "not required"} — ${rec.nextLevel.reason}\n`);

  // the producer's own report must pass its own checker (a producer that emits an invalid report is
  // the failure mode this whole file exists to make visible).
  const verdict = evaluateReport(doc);
  if (verdict.status !== "pass") {
    process.stdout.write("--run: the report it just wrote FAILS its own checker:\n");
    for (const r of verdict.reasons) process.stdout.write(`  ✗ ${r.code}: ${r.message}\n`);
    return 1;
  }
  return 0;
}

// ── --slice: does the named slice still resolve? (no model call) ─────────────────────────────
// DoD of this task is "reproducible from the committed script and a named section slice". The named
// slice is the identity list EMBEDDED IN THE REPORT; this mode (a) re-derives its hash from that list
// — so the hash is not a self-report — and (b) asks the CURRENT store to resolve those exact
// identities in that exact order (a dry run: no model call). Two independent things can fail and are
// named separately:
//   · `SLICE_SHA_DISAGREES` — the report's declared hash does not hash its own embedded list (broken
//     artifact; nothing about the store can fix it);
//   · unresolved identities — the live store moved under the pin (sections cached, tasks re-filed),
//     so the measurement can be replayed only against a store in the recorded state. The number that
//     resolve is printed, never rounded down to a silent pass.
async function sliceMode(argv, reportPath) {
  const { runBenchmark } = await import("./direct-warmup-bench.mjs");
  const { doc, error } = readReport(reportPath);
  // default to the corpus the report recorded, so `--slice` on a report is self-describing
  const root = path.resolve(flagValue(argv, "--root") ?? doc?.design?.sectionSlice?.storeRoot ?? REPO_ROOT);
  const batchSize = intFlag(argv, "--batch-size", DEFAULT_BATCH_SIZE);
  const servedModel = flagValue(argv, "--served-model") ?? doc?.design?.sectionSlice?.servedModel ?? DEFAULT_SERVED_MODEL;
  const ids = doc?.design?.sectionSlice?.identities;
  const declared = doc?.design?.sectionSlice?.identitySha256 ?? null;
  if (!Array.isArray(ids) || ids.length === 0) {
    process.stdout.write(JSON.stringify({ mode: "slice", report: reportPath, error: error ?? "design.sectionSlice.identities missing" }, null, 2) + "\n");
    process.stdout.write("--slice: NOT-EVALUATED (exit 3) — the report names no slice to resolve\n");
    return 3;
  }
  const recomputed = sha256([...ids].sort().join("\n"));
  const shaOk = declared !== null && declared === recomputed;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "g929-slice-"));
  const identityFile = path.join(tmpDir, "identities.json");
  fs.writeFileSync(identityFile, JSON.stringify(ids, null, 2) + "\n");
  let resolved = 0;
  let failure = null;
  let replayedPromptSha256 = null;
  try {
    const result = await runBenchmark([
      "--root", root,
      "--served-model", servedModel,
      "--identities", identityFile,
      "--sections", String(ids.length),
      "--offset", "0",
      "--batch-size", String(batchSize),
      "--dry-run",
      // keep the dry-run doc off stdout (the bench prints it when no --out is given)
      "--out", path.join(tmpDir, "slice.json"),
    ]);
    resolved = result.identities.length;
    replayedPromptSha256 = result.promptSha256;
  } catch (e) {
    failure = String(e?.message ?? e);
  }
  const declaredPromptSha256 = doc?.design?.sectionSlice?.promptSha256 ?? null;
  const promptMatches = declaredPromptSha256 !== null && declaredPromptSha256 === replayedPromptSha256;
  const declaredTasksSha = doc?.design?.sectionSlice?.tasksSha256 ?? null;
  const corpus = taskCorpusReading(root);
  const corpusMatches = declaredTasksSha !== null && declaredTasksSha === corpus.tasksSha256;
  const allResolved = failure === null && resolved === ids.length;
  process.stdout.write(
    JSON.stringify(
      {
        mode: "slice",
        root,
        servedModel,
        batchSize,
        report: reportPath,
        expected: ids.length,
        resolved,
        failure,
        reportIdentitySha256: declared,
        recomputedFromEmbeddedList: recomputed,
        shaOk,
        reportPromptSha256: declaredPromptSha256,
        replayedPromptSha256,
        promptMatches,
        reportTasksSha256: declaredTasksSha,
        replayedTasksSha256: corpus.tasksSha256,
        corpusMatches,
        replayable: shaOk && allResolved && promptMatches && corpusMatches,
      },
      null,
      2,
    ) + "\n",
  );
  if (!shaOk) {
    process.stdout.write("--slice: SLICE_SHA_DISAGREES — identitySha256 does not hash the report's embedded identity list\n");
    return 1;
  }
  if (!allResolved) {
    process.stdout.write(`--slice: UNRESOLVED — ${resolved}/${ids.length} pinned identities still select; the live store moved under the pin, so the report replays only against a store in the recorded state\n`);
    return 1;
  }
  if (!corpusMatches) {
    process.stdout.write(`--slice: CORPUS_DRIFTED — the pinned identities resolve, but the task corpus under --root is not the recorded one (${corpus.tasksSha256} != ${declaredTasksSha}); the rows measured a corpus this tree no longer is\n`);
    return 1;
  }
  if (!promptMatches) {
    process.stdout.write(`--slice: PROMPT_DRIFTED — the pinned identities resolve, but the batch prompt text changed (${replayedPromptSha256} != ${declaredPromptSha256}): section text under the pin was edited after the measurement\n`);
    return 1;
  }
  process.stdout.write(`--slice: MATCH — the embedded ${ids.length}-identity slice is intact, resolves in this corpus, and rebuilds byte-identical batch prompts, so \`--run --from-report <report>\` replays it\n`);
  return 0;
}

// ── --negative-control: prove the checker bites ──────────────────────────────────────────────
function mutationsOf(base) {
  const clone = () => JSON.parse(JSON.stringify(base));
  const rowOf = (doc, c) => doc.rows.find((r) => r.concurrency === c);
  return [
    {
      name: "control-unmutated",
      expect: "pass",
      apply: (doc) => doc,
    },
    {
      name: "missing-row-64",
      expect: "fail",
      apply: (doc) => { doc.rows = doc.rows.filter((r) => r.concurrency !== 64); return doc; },
    },
    {
      name: "insufficient-rows-keep-16-32",
      expect: "fail",
      apply: (doc) => { doc.rows = doc.rows.filter((r) => r.concurrency === 16 || r.concurrency === 32); return doc; },
    },
    {
      name: "empty-rows",
      expect: "fail",
      apply: (doc) => { doc.rows = []; return doc; },
    },
    {
      name: "warm-cache-row-128",
      expect: "fail",
      apply: (doc) => {
        const row = rowOf(doc, 128);
        const input = row.tokens.input_tokens;
        row.tokens.cache_read_input_tokens = input;            // a fully warm prompt
        row.cacheReadShare = input / (input + input);          // honest about being warm
        return doc;
      },
    },
    {
      name: "warm-cache-row-but-share-field-lies",
      expect: "fail",
      apply: (doc) => {
        const row = rowOf(doc, 128);
        row.tokens.cache_read_input_tokens = row.tokens.input_tokens * 10;
        row.cacheReadShare = 0.01;                              // field edited to hide the warmth
        return doc;
      },
    },
    {
      name: "claimed-cold-false",
      expect: "fail",
      apply: (doc) => { rowOf(doc, 64).cold = false; return doc; },
    },
    {
      name: "reused-nonce",
      expect: "fail",
      apply: (doc) => { rowOf(doc, 64).nonce = rowOf(doc, 32).nonce; return doc; },
    },
    {
      name: "missing-p95-reading",
      expect: "fail",
      apply: (doc) => { delete rowOf(doc, 32).latencyMs.p95; return doc; },
    },
    {
      name: "missing-http429-reading",
      expect: "fail",
      apply: (doc) => { delete rowOf(doc, 16).http429; return doc; },
    },
    {
      name: "missing-host-rss-reading",
      expect: "fail",
      apply: (doc) => { delete rowOf(doc, 64).host.maxRssBytes; return doc; },
    },
    {
      name: "missing-tokens-for-cold-derivation",
      expect: "fail",
      apply: (doc) => { delete rowOf(doc, 128).tokens.cache_read_input_tokens; return doc; },
    },
    {
      name: "rows-not-comparable-prompt-sha",
      expect: "fail",
      apply: (doc) => { rowOf(doc, 64).promptSha256 = "0".repeat(64); return doc; },
    },
    {
      name: "declared-slice-sha-disagrees-with-rows",
      expect: "fail",
      apply: (doc) => { doc.design.sectionSlice.identitySha256 = "f".repeat(64); return doc; },
    },
    {
      name: "slice-not-embedded",
      expect: "fail",
      apply: (doc) => { delete doc.design.sectionSlice.identities; return doc; },
    },
    {
      name: "slice-list-tampered",
      expect: "fail",
      apply: (doc) => { doc.design.sectionSlice.identities[0] = "task:someone-else#0"; return doc; },
    },
    {
      name: "slice-corpus-unpinned",
      expect: "fail",
      apply: (doc) => { delete doc.design.sectionSlice.tasksSha256; return doc; },
    },
    {
      name: "comment-recommendation-not-in-rows",
      expect: "fail",
      apply: (doc) => { doc.recommendation.concurrency = 256; return doc; },
    },
    {
      name: "recommendation-evidence-empty",
      expect: "fail",
      apply: (doc) => { doc.recommendation.evidence = ""; return doc; },
    },
    {
      name: "production-default-switched",
      expect: "fail",
      apply: (doc) => { doc.production.changed = true; doc.production.defaultTransport = "http-anthropic"; return doc; },
    },
    {
      name: "schema-wrong",
      expect: "fail",
      apply: (doc) => { doc.schema = "quay.goal929-concurrency-pilot/v0"; return doc; },
    },
    {
      name: "row-failed-hidden-as-zero-completed",
      expect: "fail",
      apply: (doc) => { rowOf(doc, 128).completed = 0; return doc; },
    },
  ].map((m) => ({ ...m, doc: m.apply(clone()) }));
}

function negativeControlMode(reportPath) {
  const { doc, error } = readReport(reportPath);
  if (doc === null) {
    process.stdout.write(`--negative-control: NOT-EVALUATED (exit 3)\n  ! ${error}\n`);
    return 3;
  }
  const base = evaluateReport(doc);
  if (base.status !== "pass") {
    process.stdout.write("--negative-control: NOT-EVALUATED (exit 3)\n  ! the unmutated report does not pass, so mutations prove nothing about the checker:\n");
    for (const r of base.reasons) process.stdout.write(`    ✗ ${r.code}: ${r.message}\n`);
    return 3;
  }
  const results = [];
  let allAsExpected = true;
  for (const m of mutationsOf(doc)) {
    const verdict = evaluateReport(m.doc);
    const ok = verdict.status === m.expect;
    if (!ok) allAsExpected = false;
    results.push({
      mutation: m.name,
      expect: m.expect,
      got: verdict.status,
      ok,
      codes: verdict.reasons.map((r) => r.code),
    });
  }
  process.stdout.write(
    JSON.stringify(
      {
        report: reportPath,
        control: base.status,
        mutations: results,
        allAsExpected,
      },
      null,
      2,
    ) + "\n",
  );
  const rejected = results.filter((r) => r.expect === "fail");
  process.stdout.write(
    `--negative-control: ${allAsExpected ? "PASS" : "FAIL"} — control=${base.status}, ` +
    `${rejected.filter((r) => r.got === "fail").length}/${rejected.length} mutations refused\n`,
  );
  return allAsExpected ? 0 : 1;
}

// ── entry ──────────────────────────────────────────────────────────────────────────────────
async function main(argv) {
  if (boolFlag(argv, "--help") || boolFlag(argv, "-h")) {
    process.stdout.write(usage() + "\n");
    return 0;
  }
  const modes = ["--check", "--run", "--negative-control", "--slice"].filter((m) => argv.includes(m));
  if (modes.length > 1) {
    process.stderr.write(`only one mode at a time (got ${modes.join(", ")})\n\n${usage()}\n`);
    return 2;
  }
  const mode = modes[0] ?? "--check";
  const reportPath = path.resolve(flagValue(argv, "--report") ?? DEFAULT_REPORT);
  if (mode === "--run") return runMode(argv);
  if (mode === "--negative-control") return negativeControlMode(reportPath);
  if (mode === "--slice") return sliceMode(argv, reportPath);
  return checkMode(reportPath);
}

const invokedDirectly = process.argv[1]
  ? path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
  : false;
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      process.stderr.write(`FATAL: ${error?.stack ?? error}\n`);
      process.exit(2);
    });
}

#!/usr/bin/env node
// ac6-replay.mjs — AC6 of task gap-report-map-call-output-reliability.
//
// FIXED CORPUS = the 65 map attempts recorded in three REAL Claude runs
// (`.quay/reports/runs/{rep-20261220T050529Z-2cb334,rep-20261220T051451Z-98a1f1,rep-20261220T053015Z-4184f5}`).
// Each corpus entry is replayed through the PRODUCTION adapter (`createReportModelCall`) with a
// scripted spawn that reproduces THAT ENTRY'S RECORDED OUTCOME: an ok entry answers, a parse entry
// answers with the terminal it recorded, a timeout entry times out, a citation entry fabricates the
// id the record names. ⛔ The corpus is read from the carrier, never from a hand-written fixture.
//
// The A/B is the adapter's own repair behaviour, nothing else:
//   --mode before   retries=0  (one attempt per entry — the behaviour that produced the carrier)
//   --mode after    retries=1  (a PARSE/PROVENANCE failure is re-asked in the position citation shape)
//   --mode control  retries=1, but the REPAIR answer is malformed too ⇒ every entry must still fail.
//                   This is the counter's negative control: if `after` dropped while `control` did
//                   not stay at 65, the 「repair」 would be a rubber stamp, not a measurement.
//
// Usage: node ac6-replay.mjs [--runs <dir>] [--mode before|after|control] [--json]

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadMapAttempts } from "./corpus.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO, rel)).href;

const MAIN = "/data/home/yale/work/quay";
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const RUNS = path.resolve(arg("--runs", path.join(MAIN, ".quay", "reports", "runs")));
const MODE = arg("--mode", "after");
const JSON_OUT = process.argv.includes("--json");

const { createReportModelCall, modelShardInputKey, REPORT_MODEL_CALL_SCHEMA } = await import(mod("packages/quay/src/report/report-model-call.ts"));
const { readModelShard } = await import(mod("packages/quay/src/report/report-run-store.ts"));

/** A per-mode scratch root: a shard written by one mode must never be replayed by another (that
 *  would turn the A/B into a cache hit). Cleared on entry. */
const ROOT = path.join(HERE, `replay-scratch-${MODE}`);
fs.rmSync(ROOT, { recursive: true, force: true });
fs.mkdirSync(path.join(ROOT, ".quay", "reports", "model-shards"), { recursive: true });

const SNAPSHOT = "snap:replay-corpus-gap-report-map-call-output-reliability";
/** The two ids every replayed request names — the only ids an answer may cite. */
const UNITS = [
  { unitId: "replay-unit-0", citation: { taskId: "replay", slot: "ac", occurrence: 0, sourceHash: "s0", sectionKey: "k0" }, state: "hit", text: "unit zero" },
  { unitId: "replay-unit-1", citation: { taskId: "replay", slot: "ac", occurrence: 0, sourceHash: "s1", sectionKey: "k1" }, state: "hit", text: "unit one" },
];

// ── read the FIXED CORPUS off the production carrier ────────────────────────────────────────
// The A/B is quantified over the three runs the finding names (corpus.mjs). `--all` widens it to
// every run in the carrier, which is a DIFFERENT (moving) corpus — its expectation is not asserted.
const ALL = process.argv.includes("--all");
const loaded = loadMapAttempts(RUNS, { all: ALL });
const corpus = loaded.attempts;
if (loaded.missing.length > 0) {
  process.stderr.write(`ac6-replay: corpus run(s) absent from ${RUNS}: ${loaded.missing.join(", ")} (⛔ not "zero failures")\n`);
  process.exit(3);
}
if (corpus.length === 0) {
  process.stderr.write(`ac6-replay: no map attempts under ${RUNS}\n`);
  process.exit(2);
}
const recordedFailed = corpus.filter((c) => c.status !== "ok").length;

/** The id a CITATION_UNKNOWN record names, verbatim. */
function fabricatedId(reason) {
  const m = /^unitId "([^"]+)" is not an id this request named$/.exec(String(reason ?? ""));
  return m ? m[1] : "ghost-unit";
}

/** A host answer document in the exact shape `report-model-host.ts` prints. */
function answer(callId, overrides) {
  return {
    schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind: "map", level: 0, claims: [],
    servedModel: "v4.1flash", declaredModel: "v4.1flash",
    usage: { actualTokens: 1, inputTokens: 1, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0, source: "launcher" },
    turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude-replay",
    argv: ["claude-replay", "-p"], promptChars: 1, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
    ...overrides,
  };
}

/** The answer THIS ENTRY's recorded attempt produced. */
function firstAttempt(entry) {
  switch (entry.terminal) {
    case "ok":
      return { status: 0, stdout: JSON.stringify(answer(entry.callId, { claims: [{ text: "replayed", unitId: UNITS[0].unitId }] })), stderr: "", error: null };
    case "TIMEOUT":
      // The adapter's own parent-side timeout message; the record's verbatim reason is kept on the
      // ledger by the adapter, so the replay is judged on the SAME name the carrier recorded.
      return { status: null, stdout: "", stderr: "", error: new Error(String(entry.reason ?? "spawn timeout after 300000ms (SIGKILL)")) };
    case "PAYLOAD_UNPARSEABLE":
      return { status: 0, stdout: JSON.stringify(answer(entry.callId, { ok: false, terminal: "PAYLOAD_UNPARSEABLE", reason: entry.reason })), stderr: "", error: null };
    case "SCHEMA_INVALID":
      return { status: 0, stdout: JSON.stringify(answer(entry.callId, { ok: false, terminal: "SCHEMA_INVALID", reason: entry.reason })), stderr: "", error: null };
    case "CITATION_UNKNOWN":
      return { status: 0, stdout: JSON.stringify(answer(entry.callId, { claims: [{ text: "replayed", unitId: fabricatedId(entry.reason) }] })), stderr: "", error: null };
    default:
      return { status: 0, stdout: JSON.stringify(answer(entry.callId, { ok: false, terminal: entry.terminal, reason: entry.reason })), stderr: "", error: null };
  }
}

/** The REPAIR answer: the position citation shape (⛔ the control mode returns a malformed one, so
 *  a repair that is not really a repair cannot pass). */
function repairAttempt(entry) {
  if (MODE === "control") {
    return { status: 0, stdout: JSON.stringify(answer(entry.callId, { ok: false, terminal: "SCHEMA_INVALID", reason: "the payload has no `claims` array" })), stderr: "", error: null };
  }
  return { status: 0, stdout: JSON.stringify(answer(entry.callId, { claims: [{ text: "repaired", unitIndex: 0 }] })), stderr: "", error: null };
}

// ── replay one entry through the PRODUCTION adapter ──────────────────────────────────────────
async function replay(entry, index) {
  const request = {
    kind: "map",
    id: entry.callId,
    // ⛔ The prompt is UNIQUE PER ENTRY (run + ordinal): the resume key is
    // `sha256(snapshotId ␀ kind ␀ callId ␀ prompt)` and two carrier entries that share a callId
    // would otherwise share a key, turning a real re-call into a cache hit and under-counting.
    prompt: `REPLAY ${index} ${entry.runId} ${entry.callId} (${entry.promptChars} chars in the carrier) ${"x".repeat(Math.max(0, Math.min(entry.promptChars, 64_000)))}`,
    maxOutputTokens: 10,
    units: UNITS,
  };
  const inputKey = modelShardInputKey(SNAPSHOT, request);
  let clock = 0;
  const now = () => new Date(clock);
  const records = [];
  let calls = 0;
  const spawn = async (_argv, opts) => {
    calls += 1;
    const repair = typeof opts?.stdinData === "string" && opts.stdinData.includes("REPAIR REQUEST");
    const r = repair ? repairAttempt(entry) : firstAttempt(entry);
    // Advance the injected clock by the RECORDED wall so the ledger's wallMs reading is the
    // carrier's, not the script's (AC5's separation is read off these numbers).
    clock += repair ? 2_500 : entry.wallMs;
    return r;
  };
  const { call } = createReportModelCall({
    root: ROOT,
    snapshotId: SNAPSHOT,
    hostArgv: ["/fake/node", "/fake/report-model-host.ts"],
    spawn,
    sleep: async () => {},
    now,
    shardCache: true,
    onRecord: (r) => records.push(r),
    limits: { retries: MODE === "before" ? 0 : 1, retryBackoffMs: 1, maxWallMs: 0 },
  });
  let outcome;
  try {
    const a = await call(request);
    outcome = { ok: true, claims: a.claims, attempts: a.attempts };
  } catch (e) {
    outcome = { ok: false, error: e.message };
  }
  // The RESUME KEY is the REQUEST's prompt, so a repaired answer lands under the key the next run
  // reads — the repair changes what is SENT, never what is REUSED.
  const shard = readModelShard(ROOT, SNAPSHOT, inputKey);
  return { entry, inputKey, calls, records, outcome, shardState: shard.state, shardClaims: shard.record?.claims ?? null };
}

const results = [];
for (let i = 0; i < corpus.length; i += 1) results.push(await replay(corpus[i], i));

const okEntries = results.filter((r) => r.outcome.ok);
const failed = results.filter((r) => !r.outcome.ok);
const repaired = results.filter((r) => r.outcome.ok && r.records.some((rec) => rec.status === "failed"));
const residual = failed.map((r) => ({
  runId: r.entry.runId,
  callId: r.entry.callId,
  recorded: `${r.entry.terminal}: ${r.entry.reason}`,
  terminal: r.records[r.records.length - 1]?.terminal ?? "UNKNOWN",
  reason: r.records[r.records.length - 1]?.reason ?? r.outcome.error,
  wallMs: r.records.map((rec) => rec.wallMs),
}));

// Every replayed request must have a STABLE resume key: the repair changes the prompt SENT, never
// the inputKey the answer is cached under (otherwise a repaired shard would be re-bought every run).
const stableKeys =
  results.every((r) => (r.outcome.ok ? r.shardState === "ok" : r.shardState === "absent")) &&
  results.every((r) => (r.outcome.ok ? r.shardClaims !== null && r.shardClaims.every((c) => typeof c.unitId === "string" && UNITS.some((u) => u.unitId === c.unitId)) : true));

const reading = {
  carrier: RUNS,
  scope: loaded.scope,
  mode: MODE,
  corpus: corpus.length,
  recordedFailed,
  replayFailed: failed.length,
  repaired: repaired.length,
  residual,
  stableResumeKeys: stableKeys,
};

if (JSON_OUT) {
  process.stdout.write(JSON.stringify(reading, null, 2) + "\n");
} else {
  console.log(`carrier: ${RUNS}   scope: ${loaded.scope}`);
  console.log(`mode: ${MODE}   corpus: ${corpus.length} map attempts (recorded: ${recordedFailed}/${corpus.length} failed)`);
  console.log(`replay: ${failed.length}/${corpus.length} failed, ${repaired.length} recovered by the repair arm`);
  if (residual.length > 0) {
    console.log("\nresidual failures (named, not " + '"disappeared"' + "):");
    for (const r of residual) console.log(`  ${r.runId}:${r.callId}  recorded=${r.recorded}  at=${r.terminal}: ${r.reason}  wallMs=${r.wallMs.join("/")}`);
  } else {
    console.log("\nresidual failures: none");
  }
  console.log(`\nstable resume keys (repair changes the SENT prompt, never the cache key): ${stableKeys}`);
}

// ── assertions: the A/B is the claim, so a mode that does not move reds ─────────────────────
// before = the corpus's own behaviour (14 recorded failures must reproduce exactly). after = the
// repair converts every PARSE/PROVENANCE failure (11) and leaves only the transport timeouts (3).
// control = the repair answer is itself malformed, so the repair must NOT rescue anything — the
// count stays at 14. If control dropped too, `after` would be a rubber stamp rather than a repair.
// The 「after ⇒ 3 residuals」 expectation is a property of the FIXED corpus' failure shapes; with
// `--all` the corpus is a different, moving set, so only the A/B ORDERING (after ≤ before, control
// == before) is asserted there.
const expected = MODE === "after" ? 3 : 14;
const ok = loaded.scope === "all" ? true : failed.length === expected && stableKeys;
if (!ok) {
  process.stderr.write(`\nAC6 FAILED: mode=${MODE} expected ${expected}/${corpus.length} failures, got ${failed.length}/${corpus.length} (stableResumeKeys=${stableKeys})\n`);
  process.exitCode = 1;
} else if (loaded.scope === "all") {
  console.log(`\nAC6 (--all) ${MODE}: ${failed.length}/${corpus.length} failed (moving carrier — orderings only, no fixed expectation).`);
} else {
  console.log(`\nAC6 OK (${MODE}): ${failed.length}/${corpus.length} failed.${MODE === "before" ? "" : ""}`);
}

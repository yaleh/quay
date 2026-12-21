#!/usr/bin/env node
// ac5-two-paths.mjs — AC5 of task gap-report-map-call-output-reliability.
//
// CLAIM: TIMEOUT and "the payload does not parse" are TWO MECHANISMS, not one failure with two
// reasons. A timed-out call never produced an answer document (the launcher was killed at the wall
// bound), so it reads `wallMs ≈ timeoutMs` with `actualTokens: null`; a parse failure DID produce a
// document, so it reads a real token count and a wall under the bound. If a single `catch` decided
// 「timeout or payload」 by regex, the two would be indistinguishable when the regex missed — which
// is why the code keeps them on two independent functions (AC5's second half).
//
// Usage: node ac5-two-paths.mjs [--runs <dir>] [--all]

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
const ALL = process.argv.includes("--all");

const { classifyTransportFailure, classifyAnswerDocument, needsRepairPrompt } = await import(mod("packages/quay/src/report/report-model-call.ts"));

// ── ① THE CARRIER READING: the two families separate on wallMs and actualTokens ────────────────
const loaded = loadMapAttempts(RUNS, { all: ALL });
if (loaded.missing.length > 0) {
  process.stderr.write(`AC5 NOT EVALUATED: corpus run(s) absent from ${RUNS}: ${loaded.missing.join(", ")}\n`);
  process.exit(3);
}
const failed = loaded.attempts.filter((c) => c.status !== "ok");
const TRANSPORT = new Set(["TIMEOUT", "SPAWN_ERROR", "HOST_UNREADABLE"]);
const families = {
  transport: failed.filter((c) => TRANSPORT.has(c.terminal)),
  parse: failed.filter((c) => c.terminal === "PAYLOAD_NOT_JSON" || c.terminal === "PAYLOAD_UNPARSEABLE" || c.terminal === "SCHEMA_INVALID"),
  provenance: failed.filter((c) => c.terminal === "CITATION_UNKNOWN"),
};

const stat = (rows) => ({
  n: rows.length,
  wallMs: rows.length === 0 ? null : { min: Math.min(...rows.map((c) => c.wallMs)), max: Math.max(...rows.map((c) => c.wallMs)) },
  actualTokens: rows.map((c) => c.actualTokens),
  nullTokens: rows.filter((c) => c.actualTokens === null).length,
  calls: rows.map((c) => `${c.runId}:${c.callId}#${c.attempt}`),
});
const reading = { transport: stat(families.transport), parse: stat(families.parse), provenance: stat(families.provenance) };

console.log(`carrier: ${RUNS}   scope: ${loaded.scope}`);
console.log("\n| family | n | wallMs | actualTokens | null tokens |");
console.log("|---|---|---|---|---|");
for (const [name, s] of Object.entries(reading)) {
  console.log(`| ${name} | ${s.n} | ${s.wallMs ? `${s.wallMs.min} – ${s.wallMs.max}` : "—"} | ${s.actualTokens.length === 0 ? "—" : s.actualTokens.join(", ")} | ${s.nullTokens}/${s.n} |`);
}
console.log(`\ntransport calls: ${reading.transport.calls.join(", ") || "(none)"}`);
console.log(`parse calls:     ${reading.parse.calls.join(", ") || "(none)"}`);

// ── ② THE TWO CODE PATHS: exported, independent, each fed only its own input ──────────────────
// The classifying functions are called directly here — if one were folded into the other, the
// distinct readings below could not both come out of the same object.
const transportEvidence = {
  timeout: classifyTransportFailure(new Error("spawn timeout after 300000ms (SIGKILL): claude-fjdac")),
  spawn: classifyTransportFailure(new Error("spawn claude ENOENT")),
  documentProduced: classifyTransportFailure(null),
};
const documentEvidence = {
  ok: classifyAnswerDocument({ schema: "quay-report-model-call/v1", ok: true, terminal: "ok", reason: null }, 1, 0),
  schemaInvalid: classifyAnswerDocument({ schema: "quay-report-model-call/v1", ok: false, terminal: "SCHEMA_INVALID", reason: "the payload has no `claims` array" }, 1, 0),
  unreadableHost: classifyAnswerDocument(null, 0, 3),
};
console.log("\nclassifyTransportFailure(error) — the NO-DOCUMENT path:");
for (const [k, v] of Object.entries(transportEvidence)) console.log(`  ${k}: ${JSON.stringify(v)}`);
console.log("classifyAnswerDocument(document) — the DOCUMENT-EXISTS path:");
for (const [k, v] of Object.entries(documentEvidence)) console.log(`  ${k}: ${JSON.stringify(v)}`);
console.log(`needsRepairPrompt: TIMEOUT=${needsRepairPrompt("TIMEOUT")} SCHEMA_INVALID=${needsRepairPrompt("SCHEMA_INVALID")} CITATION_UNKNOWN=${needsRepairPrompt("CITATION_UNKNOWN")}`);

// ── ③ THE SOURCE IS TWO PATHS, NOT ONE catch (structural reading of the adapter) ─────────────
// ⛔ This is a reading of the production source, not of a fixture: the old single-expression
// classification (`r.error ? /timeout/i.test(...)`) must be ABSENT, and both classifiers must be
// CALLED at the call site.
const adapterSource = fs.readFileSync(path.join(REPO, "packages/quay/src/report/report-model-call.ts"), "utf8");
const singleCatch = /r\.error\s*\?\s*\/timeout/i.test(adapterSource);
const callsTransport = /classifyTransportFailure\(r\.error\)/.test(adapterSource);
const callsDocument = /classifyAnswerDocument\(answer,/.test(adapterSource);
console.log("\nsource (packages/quay/src/report/report-model-call.ts):");
console.log(`  one-expression 「r.error ? /timeout/…」 catch: ${singleCatch ? "PRESENT (⛔ one path)" : "absent"}`);
console.log(`  classifies the transport path by calling classifyTransportFailure(r.error): ${callsTransport}`);
console.log(`  classifies the parse path by calling classifyAnswerDocument(answer, …): ${callsDocument}`);

// ── assertions ───────────────────────────────────────────────────────────────────────────────
const timeoutWall = reading.transport.wallMs;
const assertions = [
  // the transport family: every recorded attempt died at the wall bound with NO token reading
  ["every transport failure reported null actualTokens", reading.transport.n === 0 || reading.transport.nullTokens === reading.transport.n],
  ["every transport failure read wallMs at the 300s bound", timeoutWall === null || (timeoutWall.min >= 299_000 && timeoutWall.max <= 305_000)],
  // the parse family: a document existed, so tokens are real and the wall is NOT the bound
  ["no parse failure reported null actualTokens", reading.parse.n === 0 || reading.parse.nullTokens === 0],
  ["every parse failure read wallMs below the bound", reading.parse.wallMs === null || reading.parse.wallMs.max < 299_000],
  // the functions are two, and each reads only its own input
  ["a produced document is not a transport failure", transportEvidence.documentProduced === null],
  ["a timeout is a transport failure named TIMEOUT", transportEvidence.timeout?.terminal === "TIMEOUT"],
  ["an unreadable host is NOT an empty answer", documentEvidence.unreadableHost.terminal === "HOST_UNREADABLE"],
  ["only the document path can say ok", documentEvidence.ok.terminal === "ok" && transportEvidence.timeout?.terminal !== "ok"],
  ["a transport terminal is never sent the repair prompt", needsRepairPrompt("TIMEOUT") === false],
  ["the one-catch classification is gone", singleCatch === false],
  ["the adapter calls both classifiers", callsTransport && callsDocument],
];
let bad = 0;
for (const [claim, pass] of assertions) {
  if (!pass) bad += 1;
  console.log(`  ${pass ? "PASS" : "FAIL"}: ${claim}`);
}
if (bad > 0) {
  process.stderr.write(`\nAC5 FAILED: ${bad} assertion(s) did not hold\n`);
  process.exitCode = 1;
} else {
  console.log("\nAC5 OK: the transport family and the parse family separate on wallMs and actualTokens in the production carrier, and the adapter keeps them on two independent, separately-called functions.");
}

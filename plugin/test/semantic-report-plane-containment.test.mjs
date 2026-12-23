// @test-group engine
// semantic-report-plane-containment.test.mjs — THE CONTAINMENT WITNESS of the report plane's
// provenance block (AC-1045, task gap-goal923-transport-provenance-enforceable-ac).
//
// AC-1045's criterion (`goals/AC-1045-*.md`) requires four NAMED arms to exist and pass before it
// will read a production carrier as valid:
//
//   transport-is-recorded-not-omitted                     — a model run's run.json carries the
//                                                           top-level provenance block WITH a
//                                                           transport value (not absent, not null).
//   injected-run-cannot-read-as-claude-code                — a run answered by an injected seam
//                                                           records `injected`; the launcher is
//                                                           NEVER invoked (0 spawns), and a
//                                                           deliberate spawn is the counter's
//                                                           negative control (1).
//   zero-real-model-invocations-under-a-failing-launcher   — a model run whose host cannot be
//                                                           resolved fails closed by name, spawns
//                                                           nothing, and records `transport:
//                                                           "unknown"` WITH a named reason.
//   wrong-role-for-job-fails-closed                        — a carrier naming a borrowed identity
//                                                           (`task-worker`) for the report job is
//                                                           REJECTED by the one shared verdict
//                                                           (`reportProvenanceVerdict`), the same
//                                                           closed sets AC-1045's criterion judges.
//
// ⛔ NO ARM HERE CALLS A REAL MODEL. Every arm injects its seam; the counting `spawn` is a stub
// that answers the host protocol (or is never reached). The witness exists to prove that the
// CARRIER states which seam carried the calls — not to spend a launcher call.
//
// The last arm doubles as the answer to 「can this witness be fooled?」: it asserts the verdict is
// not constant — the honest twin of the wrong-role carrier passes, and a reasonless `unknown`
// transport is refused at the builder (硬规则 3b: 「could not tell」 must not share a shape with
// 「told」).
//
// Run: node --test --test-reporter=tap plugin/test/semantic-report-plane-containment.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { runFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { reportProvenanceVerdict, reportJobProvenance, REPORT_SYNTHESIZER_ROLE, REPORT_TRANSPORTS } = await import(
  mod("packages/quay/src/core/profile-roles.ts")
);
const { REPORT_MODEL_CALL_SCHEMA } = await import(mod("packages/quay/src/report/report-model-call.ts"));

const createdDirs = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
process.on("exit", () => {
  for (const dir of createdDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* already gone */
    }
  }
});

const long = (label, chars) => `${label} `.repeat(Math.ceil(chars / (label.length + 1))).slice(0, chars);
const task = (id, body) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body });
const TASKS = [
  task(
    "gap-containment-1",
    [
      `## Contract\n${long("contract one", 220)}\n`,
      `## Acceptance Criteria\n- [ ] ${long("ac one", 220)}\n`,
      `## Definition of Done\n${long("dod one", 220)}\n`,
    ].join("\n"),
  ),
  task(
    "gap-containment-2",
    [`## Contract\n${long("contract two", 220)}\n`, `## Acceptance Criteria\n- [ ] ${long("ac two", 220)}\n`].join("\n"),
  ),
];
const nsFor = (root) => ({
  servedModel: "unassigned",
  promptSchema: "quay-section-extract-prompt/v1",
  extractionContract: "quay-section-extraction/v1",
  canonicalizationVersion: "quay-section-canonicalization/v1",
  root,
});
/** The synthesis plan a model run is prepared with. `role` is overridable so the wrong-role arm can
 *  name a borrowed identity exactly the way a broken caller would. */
const modelSynthesis = (role = REPORT_SYNTHESIZER_ROLE) => ({
  source: "model",
  role,
  limits: { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 },
});
const REPLAY_DECLARED_MODEL = "v4.1flash";
const REPLAY_HOST_ARGV = ["/replay/node", "/replay/report-model-host.ts"];

/** A `spawn` that answers the host protocol AND counts every invocation. The count is the reading
 *  the containment arms turn on: an injected seam must leave it at 0, and calling it once on
 *  purpose must move it to 1 (otherwise a stuck counter would read as 「contained」). */
function countingHostReplay() {
  const seen = [];
  const spawn = async (argv, opts) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = String(opts?.stdinData ?? "");
    seen.push({ callId, kind, argv, promptChars: prompt.length });
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id, i) =>
      kind === "map" ? { text: `replayed claim ${i} of ${callId}`, unitId: id } : { text: `replayed merge ${i} of ${callId}`, claimId: id },
    );
    const answer = {
      schema: REPORT_MODEL_CALL_SCHEMA,
      ok: true,
      callId,
      kind,
      level: kind === "map" ? 0 : 1,
      claims,
      servedModel: REPLAY_DECLARED_MODEL,
      declaredModel: REPLAY_DECLARED_MODEL,
      usage: { actualTokens: 7, inputTokens: 6, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0, source: "launcher" },
      turns: 1,
      stopReason: "end_turn",
      terminal: "ok",
      reason: null,
      launcher: "replay",
      argv,
      promptChars: prompt.length,
      promptViaStdin: true,
      wallMs: 1,
      stdoutBytes: 1,
      stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  return { spawn, seen };
}

/** The injected whole-seam answer (`executeReportRun`'s `call`). It never reaches the adapter. */
function injectedSeam() {
  const calls = [];
  const call = async (request) => {
    calls.push(request.id);
    if (request.kind === "map") {
      return { claims: request.units.map((u) => ({ text: `injected claim about ${u.unitId}`, unitId: u.unitId })), usage: { actualTokens: 1 } };
    }
    return { claims: request.claims.map((c) => ({ text: `injected merge of ${c.claimId}`, claimId: c.claimId })), usage: { actualTokens: 1 } };
  };
  return { call, calls };
}

/** Run one model report to its terminal state and return the manifest AS PERSISTED. */
async function runModelReport(root, { synthesis, execute }) {
  const prepared = prepareReportRun({ root, tasks: TASKS, provider: "native", namespace: nsFor(root), now: () => new Date(), synthesis });
  const result = await executeReportRun({ root, runId: prepared.runId, ...execute });
  const onDisk = JSON.parse(fs.readFileSync(runFilePath(root, prepared.runId), "utf8"));
  return { runId: prepared.runId, result, onDisk, reread: readRun(root, prepared.runId) };
}

test("transport-is-recorded-not-omitted", async () => {
  const root = tmp("containment-transport-");
  const { spawn, seen } = countingHostReplay();
  const run = await runModelReport(root, { synthesis: modelSynthesis(), execute: { spawn, hostArgv: REPLAY_HOST_ARGV, sleep: async () => {} } });

  assert.equal(run.result.run?.phase, "succeeded", `the replayed model run must succeed — ${run.result.error}`);
  assert.ok(seen.length >= 1, "the adapter really drove the host protocol (a run with no calls would not exercise the block)");

  const provenance = run.onDisk.provenance;
  assert.ok(provenance && typeof provenance === "object", "run.json must carry a TOP-LEVEL provenance block (not omitted, not null)");
  for (const field of ["job", "role", "declaredModel", "transport"]) {
    assert.equal(typeof provenance[field], "string", `provenance.${field} must be a string on the persisted carrier`);
    assert.notEqual(provenance[field].trim(), "", `provenance.${field} must not be empty`);
  }
  assert.equal(provenance.job, "report-map-reduce");
  assert.equal(provenance.role, REPORT_SYNTHESIZER_ROLE);
  assert.equal(provenance.transport, "replay", "an injected spawn seam is a REPLAY — the launcher argv is real, the answer is canned");
  assert.equal(REPORT_TRANSPORTS.includes(provenance.transport), true);
  // `declaredModel` is projected from the attempts that RAN, so it is the value the host read off
  // its own argv — not a value the preparation handed to the manifest.
  assert.equal(provenance.declaredModel, REPLAY_DECLARED_MODEL);

  const verdict = reportProvenanceVerdict(provenance);
  assert.deepEqual(verdict, { ok: true, problems: [] }, `the carrier must pass the one shared verdict — ${verdict.problems.join(" | ")}`);
});

test("injected-run-cannot-read-as-claude-code", async () => {
  const root = tmp("containment-injected-");
  const { spawn, seen } = countingHostReplay();
  const seam = injectedSeam();
  const run = await runModelReport(root, { synthesis: modelSynthesis(), execute: { call: seam.call, spawn, hostArgv: REPLAY_HOST_ARGV, sleep: async () => {} } });

  assert.equal(run.result.run?.phase, "succeeded", `the injected run must succeed — ${run.result.error}`);
  assert.ok(seam.calls.length >= 1, "the injected seam really answered the run");
  assert.equal(run.onDisk.provenance.transport, "injected", "an injected `call` seam did not travel over the Claude Code CLI and must not claim it");
  assert.notEqual(run.onDisk.provenance.transport, "claude-code");
  // THE CONTAINMENT READING: the production adapter was never reached ⇒ zero launcher processes.
  assert.equal(seen.length, 0, "an injected seam must start ZERO launcher processes");
  assert.equal(run.onDisk.modelCalls.length, 0, "an injected seam records no adapter ledger entries (that is what makes modelCalls a real reading)");
  // NEGATIVE CONTROL for the counter itself: a zero that cannot move is not a measurement (硬规则 4).
  await spawn(REPLAY_HOST_ARGV, { stdinData: "[gap-containment-1|contract#0] probe" });
  assert.equal(seen.length, 1, "the spawn counter must be able to move — otherwise 「0 spawns」 proves nothing");
});

test("zero-real-model-invocations-under-a-failing-launcher", async () => {
  const root = tmp("containment-failing-launcher-");
  const { spawn, seen } = countingHostReplay();
  const run = await runModelReport(root, { synthesis: modelSynthesis(), execute: { spawn, hostArgv: null, sleep: async () => {} } });

  assert.equal(run.result.run?.phase, "failed", "an unresolvable host must FAIL the run, never fall back to a deterministic report");
  assert.match(String(run.onDisk.error ?? ""), /report model host is not available/i, "the failure must name the missing launcher");
  assert.equal(seen.length, 0, "no launcher (real or replayed) may be spawned when the host cannot be resolved");
  assert.equal(run.onDisk.provenance.transport, "unknown", "nothing carried the calls ⇒ `unknown`, not a claimed transport");
  assert.equal(typeof run.onDisk.provenance.reason, "string");
  assert.notEqual(run.onDisk.provenance.reason.trim(), "", "`unknown` must carry a NAMED reason (硬规则 3b)");
  assert.equal(run.onDisk.modelCalls.length, 0, "a failed-before-spawn run records no attempt");
});

test("wrong-role-for-job-fails-closed", async () => {
  const root = tmp("containment-wrong-role-");
  // A broken caller names a BORROWED identity for the report job. The carrier records what really
  // ran (⛔ the writer never launders the role), and the shared verdict REFUSES it — the same closed
  // sets AC-1045's criterion applies every round.
  const seam = injectedSeam();
  const run = await runModelReport(root, { synthesis: modelSynthesis("task-worker"), execute: { call: seam.call } });
  assert.equal(run.onDisk.provenance.role, "task-worker", "the carrier must state the role that really ran, not a replacement");

  const borrowed = reportProvenanceVerdict(run.onDisk.provenance);
  assert.equal(borrowed.ok, false, "a borrowed identity must FAIL CLOSED");
  assert.equal(
    borrowed.problems.some((problem) => /borrowed identity/.test(problem) && /task-worker/.test(problem)),
    true,
    `the refusal must NAME the borrowed role — got ${JSON.stringify(borrowed.problems)}`,
  );

  // The verdict is not constant: the honest twin of the same carrier passes. (`declaredModel` is
  // filled here because an INJECTED run never reads a launcher argv — the honest reading of that
  // field is `null`, which the verdict reports as missing; the arm is about the ROLE.)
  const honest = reportProvenanceVerdict({ ...run.onDisk.provenance, role: REPORT_SYNTHESIZER_ROLE, declaredModel: REPLAY_DECLARED_MODEL });
  assert.deepEqual(honest, { ok: true, problems: [] });

  // And a job/role mismatch is refused even when the role is not on the borrowed list.
  const foreign = reportProvenanceVerdict({ ...run.onDisk.provenance, role: "some-other-job", declaredModel: REPLAY_DECLARED_MODEL });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.problems.some((problem) => /is not this job's own role/.test(problem)), true);

  // A reasonless `unknown` cannot even be MINTED: 「could not tell」 has no shape in common with a
  // reading (硬规则 3b).
  assert.throws(
    () => reportJobProvenance({ declaredModel: "v4.1flash", transport: "unknown" }),
    /TRANSPORT_UNKNOWN_WITHOUT_REASON/,
    "the builder must refuse transport=unknown without a named reason",
  );
  assert.equal(reportJobProvenance({ declaredModel: null, transport: "unknown", reason: "the host argv was never resolved" }).transport, "unknown");
});

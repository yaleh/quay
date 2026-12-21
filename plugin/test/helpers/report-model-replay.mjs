// report-model-replay.mjs — the MODEL-SEAM RUN shared by the report tests that need a report which
// is ALLOWED to hold the formal `latest.json` pointer (AC-1004, task
// gap-goal920-latest-promotion-model-citation-gate).
//
// ── WHY A `call:` SEAM IS NOT ENOUGH (and why this helper exists) ────────────────────────────
// `report.modelSynthesis.modelCalls` is the repo's established discriminator between a REAL model
// run and a replay: it is incremented ONLY by the production adapter's own ledger
// (`report-service.ts`'s `onRecord`), so a `call:`-injected seam records `modelCalls:0`.
// `coldstart-warmup-carrier.ts` depends on exactly that reading (「a model-seam replay records 0」),
// and the promotion gate (AC-1004) refuses a report whose `modelCalls` is 0 — a zero-call report is
// a deterministic report, whether it was replayed or not.
//
// So to exercise the gate's POSITIVE arm a test must run the PRODUCTION ADAPTER with its host
// process replayed: `hostArgv` names a host that does not exist and `spawn` answers the host
// protocol itself. ⛔ NO TEST EVER SPAWNS A MODEL — the only spawn site in `report/` is the adapter,
// and every test that reaches it injects this replay.
//
// The answer is built in the request's OWN schema: a map call cites unit ids, a reduce call cites
// claim ids (the only two shapes the executor accepts).

import { REPORT_MODEL_CALL_SCHEMA } from "../../../packages/quay/src/report/report-model-call.ts";

/** The synthesis plan a model run is prepared with. `limits` is explicit so no test waits on a
 *  default timeout; the replay never fails, so no retry/backoff is ever taken. */
export const MODEL_SYNTHESIS = {
  source: "model",
  role: "meta-driver",
  limits: { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 },
};

/** The served model the replayed host reports. Never a real model's name being claimed as run. */
export const REPLAY_SERVED_MODEL = "v4.1flash";

/** A host argv that cannot exist — the replay is injected, so it is never executed. */
export const REPLAY_HOST_ARGV = ["/replay/node", "/replay/report-model-host.ts"];

/** Every replayed shard reports this many actual tokens (a MEASURED reading, not a reservation). */
export const REPLAY_ACTUAL_TOKENS = 11;

/**
 * A `spawn` that answers the host protocol correctly for every shard it is asked about.
 * Returns `{ spawn, seen }`; `seen` records each invocation (callId, kind, prompt, argv) so a test
 * can assert how many launcher processes the adapter started.
 */
export function hostReplay() {
  const seen = [];
  const spawn = async (argv, opts) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = opts.stdinData;
    seen.push({ callId, kind, prompt, argv });
    // The ids are re-derived from the prompt the adapter sent — the same text a model would read.
    const ids = [...String(prompt).matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id, i) =>
      kind === "map" ? { text: `model claim ${i} of ${callId}`, unitId: id } : { text: `model merge ${i} of ${callId}`, claimId: id },
    );
    const answer = {
      schema: REPORT_MODEL_CALL_SCHEMA,
      ok: true,
      callId,
      kind,
      level: kind === "map" ? 0 : 1,
      claims,
      servedModel: REPLAY_SERVED_MODEL,
      declaredModel: REPLAY_SERVED_MODEL,
      usage: { actualTokens: REPLAY_ACTUAL_TOKENS, inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
      turns: 1,
      stopReason: "end_turn",
      terminal: "ok",
      reason: null,
      launcher: "replay",
      argv,
      promptChars: String(prompt).length,
      promptViaStdin: true,
      wallMs: 1,
      stdoutBytes: 1,
      stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  return { spawn, seen };
}

/** The `executeReportRun` options that turn a prepared `model` run into a replayed model run. */
export function replayExecuteOptions() {
  const { spawn } = hostReplay();
  return { spawn, hostArgv: REPLAY_HOST_ARGV, sleep: async () => {} };
}

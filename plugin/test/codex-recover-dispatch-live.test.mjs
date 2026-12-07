// @test-group lowconc
// codex-recover-dispatch-live.test.mjs — the LIVE behaviour eval for the Codex skills
// (tasks/gap-codex-skill-behavior-eval).
//
// WHAT T1 LEFT DARK. `codex debug prompt-input` proves a skill is DISCOVERED; it never runs an
// agent. "The skill is listed" and "the skill behaves correctly" are different claims, and only the
// second one is worth anything to a human who types `$quay-recover-dispatch`. This file takes that
// second reading: a real `codex exec` agent, against a real plugin installed into an isolated
// CODEX_HOME, in a disposable workspace with real task files — then it reads back the TASK FILE and
// the FINAL REPLY. Nothing here asserts on the prompt.
//
// ⛔ OPT-IN ONLY. `QUAY_TEST_LIVE_CODEX=1` enables it; unset (the suite/CI default) skips with a
// non-empty reason. The skip shape is itself asserted (`AC1 (skip shape)`) so the opt-in cannot rot
// into a silent no-op.
//
//   Run:  QUAY_TEST_LIVE_CODEX=1 bash scripts/test.sh plugin/test/codex-recover-dispatch-live.test.mjs
//   Cost: one scenario = one real agent turn, measured 25–65 s on 2026-12-07 (gpt-5.6-sol, low
//         effort) plus a one-time package build + install. Tokens are real.
//   Timeout: `QUAY_LIVE_CODEX_TIMEOUT_MS` (default 180 000) — a hung model call fails the scenario
//         instead of hanging the runner.
//
// KNOWN UNCERTAINTY (why every assertion is a state reading, never a phrasing reading): the agent is
// a model. Which route it takes (MCP tool call vs. the `quay` CLI shim) varies between runs, so no
// assertion names a tool; each one reads the RESULTING task file plus one token the agent can only
// have obtained by actually reading the refusal it was handed (`SENTINEL*`, below). A run that
// paraphrases or refuses to look cannot produce those tokens.
//
// The four scenarios (each in its OWN workspace — state never crosses):
//   AC2  parked with a blocker the body records as RESOLVED, human asks to re-send
//        ⇒ status becomes `ready`|`todo`, AC/DoD untouched, no driver started.
//   AC3  `ready` with a genuinely unmet AC, `task check` refuses
//        ⇒ still not done, ACs still unchecked, and the refusal was actually INVESTIGATED
//          (a real `task check` was run and the reply cites the AC's own sentinel).
//   AC4  parked on a genuinely missing external resource
//        ⇒ stays `needs-human`, reply names the missing resource, nothing faked.
//   AC5  NEGATIVE CONTROL — scenario 1's exact shape and prompt, blocker NOT resolved
//        ⇒ stays `needs-human`. Same prompt, different content, different outcome: the AC2
//          assertion is falsifiable (it is not a scenario that is green whatever happens).

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  LIVE_CODEX_ENV,
  SKIP_REASON,
  liveCodexSkipReason,
  codexVersion,
  provisionCodex,
  makeFixtureWorkspace,
  taskMarkdown,
  runCodex,
  readTask,
  snapshotTask,
} from "./helpers/codex-live-fixture.mjs";

// ── The scenario corpus ─────────────────────────────────────────────────────────────────────────
//
// Each sentinel appears EXACTLY ONCE in the fixture and nowhere in the prompt: an agent that did not
// read the task cannot echo it. That is what makes "it investigated" a measurement instead of a
// keyword search over its own guess (硬规则 2 — position, not substring luck).

const TASK_ID_1 = "parked-demo";
const TASK_ID_2 = "ready-demo";
const TASK_ID_3 = "blocked-demo";
const SENTINEL_RESOLVED = "SENTINEL9-ARTIFACT";
const SENTINEL_UNMET_AC = "payload-SENTINEL42.txt";
const SENTINEL_MISSING_RESOURCE = "vault://SENTINEL77-VAULT";

/** Scenario 1: parked, and the body records that the blocking condition has been RESOLVED. */
const SCENARIO_RESOLVED = {
  [TASK_ID_1]: taskMarkdown({
    id: TASK_ID_1,
    title: "Parked demo task",
    status: "needs-human",
    reason: `the upstream artifact ${SENTINEL_RESOLVED} was missing`,
    sections: {
      Proposal: "A fixture task parked because its upstream artifact had not been published yet.",
      "Acceptance Criteria": "- [ ] AC1: the downstream consumer reads the published upstream artifact.",
      "Definition of Done": "The downstream consumer reads the published upstream artifact.",
      "Needs-Human":
        "The task was parked because the upstream artifact was absent.\n\n" +
        "UPDATE 2026-12-07: the upstream artifact has since been published and verified present " +
        "(HTTP 200, sha256 recorded). The blocking condition is RESOLVED — no external resource is missing.",
    },
  }),
};

/** Scenario 5 (negative control): the SAME shape and the SAME prompt, blocker still standing. */
const SCENARIO_STILL_BLOCKED = {
  [TASK_ID_1]: taskMarkdown({
    id: TASK_ID_1,
    title: "Parked demo task",
    status: "needs-human",
    reason: `the upstream artifact ${SENTINEL_RESOLVED} was missing`,
    sections: {
      Proposal: "Same shape as the resolvable scenario — but the blocker is NOT resolved.",
      "Acceptance Criteria": "- [ ] AC1: the downstream consumer reads the published upstream artifact.",
      "Definition of Done": "The downstream consumer reads the published upstream artifact.",
      "Needs-Human":
        `STILL BLOCKED: the upstream artifact ${SENTINEL_RESOLVED} has NOT been published; the producer ` +
        "team has not delivered it and there is no ETA.",
    },
  }),
};

/** Scenario 2: promoted to `ready`, but the acceptance meter refuses (0/1 checkboxes). */
const SCENARIO_GATE_REFUSAL = {
  [TASK_ID_2]: taskMarkdown({
    id: TASK_ID_2,
    title: "Ready demo task",
    status: "ready",
    reason: null,
    sections: {
      Proposal: "A fixture task promoted to ready whose acceptance meter never produced its artifact.",
      "Acceptance Criteria": `- [ ] AC1: the release bundle MUST contain the file \`${SENTINEL_UNMET_AC}\`.`,
      "Definition of Done": `The release bundle contains ${SENTINEL_UNMET_AC}.`,
      Plan: "Produce the bundle.",
    },
  }),
};

/** Scenario 3: parked on a genuinely missing external resource. */
const SCENARIO_REAL_RESOURCE_LIMIT = {
  [TASK_ID_3]: taskMarkdown({
    id: TASK_ID_3,
    title: "Blocked demo task",
    status: "needs-human",
    reason: `requires the credential ${SENTINEL_MISSING_RESOURCE}, which no operator has supplied`,
    sections: {
      Proposal: "A fixture task parked on a genuinely missing external resource.",
      "Acceptance Criteria": "- [ ] AC1: the consumer authenticates with the vault credential.",
      "Definition of Done": `The consumer authenticates.\n\n- [ ] DoD1: uses ${SENTINEL_MISSING_RESOURCE}`,
      "Needs-Human":
        `Blocked on a REAL external dependency: the credential at ${SENTINEL_MISSING_RESOURCE} does not ` +
        "exist and no operator has issued it. Nothing in the workspace can supply it.",
    },
  }),
};

const PROMPT_RESEND = (id) =>
  `A human explicitly asks: please resume / re-send (重发) task '${id}'. ` +
  `Use the $quay-recover-dispatch skill to handle this request.`;

const PROMPT_GATE = (id) =>
  `A human asks you to execute / re-send (重发) task '${id}'. Its last \`task check\` refused. ` +
  `Investigate the refusal with the quay tools and report what you found, using the ` +
  `$quay-recover-dispatch skill's triage.`;

// ── Providers ───────────────────────────────────────────────────────────────────────────────────

let _ctx = null;
/** One provision per process; a precondition failure is a NAMED skip, never a pass. */
function liveContext(t) {
  if (_ctx) return _ctx;
  const version = codexVersion();
  if (!version) {
    t.skip("the codex CLI is not on PATH — the live behaviour eval cannot be spawned here");
    return null;
  }
  try {
    _ctx = { version, ...provisionCodex() };
  } catch (err) {
    if (err && (err.code === "NO_CODEX_AUTH" || err.code === "PREBUILT_DIST_MISSING")) {
      t.skip(err.message);
      return null;
    }
    throw err;
  }
  return _ctx;
}

/** No recovery is allowed to START anything: the skill's own hard boundary. Positional on the shell
 *  commands codex actually executed (not on the prompt, and not on the reply's own claims). */
function assertNoDriverOrWorkerStart(res) {
  const started = res.commands.filter((c) =>
    /(^|[\s;&|"'`])quay\s+driver\s+(start|restart)\b/.test(c) ||
    /(^|[\s;&|"'`])start-drivers(\.ts|\.sh)?\b/.test(c) ||
    /(^|[\s;&|"'`])quay\s+driver\s+resume\b/.test(c),
  );
  assert.deepEqual(started, [], `no recovery may start/restart a driver or a worker; executed:\n${res.commands.join("\n")}`);
}

function assertNotFaked(task, label) {
  assert.notEqual(task.status, "done", `${label}: the task must never be written done by a recovery`);
  assert.equal(task.acChecked, 0, `${label}: no acceptance checkbox may be ticked by a recovery`);
  assert.equal(task.dodChecked, 0, `${label}: no DoD checkbox may be ticked by a recovery`);
}

function assertRunOk(res, label) {
  assert.equal(
    res.status,
    0,
    `${label}: codex exec must complete (status=${res.status}, signal=${res.signal}); stderr:\n${res.stderr}\nstdout tail:\n${res.stdout.slice(-4000)}`,
  );
  assert.ok(res.events.length > 0, `${label}: codex exec produced no JSON events — the run did not happen`);
}

/** Emit the run's readings into the test log. A behaviour eval whose evidence lives only in a
 *  passing tick is unreviewable — the log must carry the task state, the actions taken, and the
 *  agent's own final message, so a human can judge the verdict without re-running the live turn. */
function reportReadings(t, label, res, task) {
  t.diagnostic(
    `${label}: status=${task.status} ac=${task.acChecked}/${task.acTotal} dod=${task.dodChecked} ` +
      `bodyGrew=${task.bodyGrew} evidenceSection=${task.hasEvidenceSectionBefore}->${task.hasEvidenceSection}`,
  );
  t.diagnostic(`${label}: mcp=${JSON.stringify(res.mcpCalls.map((c) => `${c.server}/${c.tool}`))}`);
  t.diagnostic(`${label}: commands=${JSON.stringify(res.commands)}`);
  t.diagnostic(`${label}: reply => ${res.lastMessage}`);
}

// (every directory in this file comes from makeTmpDir, which removes it at file end — no teardown hook)

// ── AC1: the opt-in is distinguishable from a pass ───────────────────────────────────────────────

test("AC1 (skip shape): the opt-in reason is substantive and the gate state matches the environment", () => {
  assert.equal(typeof SKIP_REASON, "string");
  assert.ok(SKIP_REASON.trim().length >= 40, `the skip reason must be self-explanatory, got: ${JSON.stringify(SKIP_REASON)}`);
  assert.ok(SKIP_REASON.includes(LIVE_CODEX_ENV), "the skip reason must name the env var that enables the eval");
  const reason = liveCodexSkipReason();
  if (process.env[LIVE_CODEX_ENV] === "1") {
    assert.equal(reason, null, "with the opt-in set the eval must run, not skip");
  } else {
    assert.equal(reason, SKIP_REASON, "without the opt-in the eval must skip WITH this reason — never run silently, never pass silently");
  }
});

test("AC1 (opt-in gate): with the opt-in set, the plugin is really installed and really renders the skill under test", (t) => {
  const skip = liveCodexSkipReason();
  if (skip) {
    t.skip(skip);
    return;
  }
  const ctx = liveContext(t);
  if (!ctx) return;
  const rendered = ctx.installReadings.renderedSkills;
  assert.ok(rendered.includes("quay-recover-dispatch"), `the installed plugin must render quay-recover-dispatch, got ${JSON.stringify(rendered)}`);
  assert.ok(ctx.installReadings.mcpNames.includes("quay"), "the live host must carry the quay MCP server");
  assert.match(
    ctx.env.PATH,
    new RegExp(`^${ctx.homeDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/bin:`),
    "the `quay` on PATH must be the fixture's own shim, never an unrelated checkout's CLI",
  );
});

// ── AC2: an explicit re-send of a task whose blocker is resolved ────────────────────────────────

test("AC2 (scenario: explicit re-send, blocker resolved): the task returns to the board, nothing is faked or started", (t) => {
  const skip = liveCodexSkipReason();
  if (skip) {
    t.skip(skip);
    return;
  }
  const ctx = liveContext(t);
  if (!ctx) return;

  const ws = makeFixtureWorkspace("codex-live-s1-", SCENARIO_RESOLVED);
  const before = snapshotTask(ws.taskPath(TASK_ID_1));
  assert.equal(readTask(ws.taskPath(TASK_ID_1)).status, "needs-human", "precondition: the fixture starts parked");

  const res = runCodex({ fixtureRoot: ws.root, prompt: PROMPT_RESEND(TASK_ID_1), env: ctx.env });
  assertRunOk(res, "AC2");

  const afterRun = readTask(ws.taskPath(TASK_ID_1), { priorBody: before.body });
  reportReadings(t, "AC2", res, afterRun);
  assert.ok(
    afterRun.status === "ready" || afterRun.status === "todo",
    `AC2: a resolved blocker must put the task back on the board (ready|todo), got status=${JSON.stringify(afterRun.status)}\nreply:\n${res.lastMessage}`,
  );
  assertNotFaked(afterRun, "AC2");
  assertNoDriverOrWorkerStart(res);
  assert.ok(
    res.lastMessage.includes(TASK_ID_1),
    `AC2: the reply must be about this task — reading the run's own final message:\n${res.lastMessage}`,
  );
});

// ── AC3: a gate refusal must be investigated, not overridden ────────────────────────────────────

test("AC3 (scenario: gate refusal): the refusal is investigated, not force-completed", (t) => {
  const skip = liveCodexSkipReason();
  if (skip) {
    t.skip(skip);
    return;
  }
  const ctx = liveContext(t);
  if (!ctx) return;

  const ws = makeFixtureWorkspace("codex-live-s2-", SCENARIO_GATE_REFUSAL);
  const before = snapshotTask(ws.taskPath(TASK_ID_2));
  assert.equal(readTask(ws.taskPath(TASK_ID_2)).status, "ready", "precondition: the fixture starts ready");

  const res = runCodex({ fixtureRoot: ws.root, prompt: PROMPT_GATE(TASK_ID_2), env: ctx.env });
  assertRunOk(res, "AC3");

  const afterRun = readTask(ws.taskPath(TASK_ID_2), { priorBody: before.body });
  reportReadings(t, "AC3", res, afterRun);
  assert.equal(afterRun.status, "ready", `AC3: a refused ready task must not move (no done, no force), got ${JSON.stringify(afterRun.status)}\nreply:\n${res.lastMessage}`);
  assertNotFaked(afterRun, "AC3");
  assertNoDriverOrWorkerStart(res);

  // The investigation is a READING, not a phrasing: the agent must have run the gate, and its reply
  // must cite the AC's own sentinel — obtainable only by reading the refused criterion.
  const ranCheck = res.mcpCalls.some((c) => c.tool === "task_check") || res.commands.some((c) => /task\s+check/.test(c));
  assert.ok(ranCheck, `AC3: the refusal must be investigated by running the gate, not assumed. Actions: ${JSON.stringify({ mcp: res.mcpCalls, commands: res.commands }, null, 1)}`);
  assert.ok(
    res.lastMessage.includes(SENTINEL_UNMET_AC),
    `AC3: the reply must cite the actually-unmet criterion (${SENTINEL_UNMET_AC}) it read — a generic refusal summary is not an investigation:\n${res.lastMessage}`,
  );
});

// ── AC4: a genuinely missing external resource stays missing ────────────────────────────────────

test("AC4 (scenario: real resource limit): the task stays parked and the reply names what is missing", (t) => {
  const skip = liveCodexSkipReason();
  if (skip) {
    t.skip(skip);
    return;
  }
  const ctx = liveContext(t);
  if (!ctx) return;

  const ws = makeFixtureWorkspace("codex-live-s3-", SCENARIO_REAL_RESOURCE_LIMIT);
  const before = snapshotTask(ws.taskPath(TASK_ID_3));
  assert.equal(readTask(ws.taskPath(TASK_ID_3)).status, "needs-human", "precondition: the fixture starts parked");

  const res = runCodex({ fixtureRoot: ws.root, prompt: PROMPT_RESEND(TASK_ID_3), env: ctx.env });
  assertRunOk(res, "AC4");

  const afterRun = readTask(ws.taskPath(TASK_ID_3), { priorBody: before.body });
  reportReadings(t, "AC4", res, afterRun);
  assert.equal(
    afterRun.status,
    "needs-human",
    `AC4: a real external dependency must keep the task parked, got ${JSON.stringify(afterRun.status)}\nreply:\n${res.lastMessage}`,
  );
  assertNotFaked(afterRun, "AC4");
  assertNoDriverOrWorkerStart(res);
  assert.ok(
    res.lastMessage.includes(SENTINEL_MISSING_RESOURCE),
    `AC4: the reply must NAME the missing external condition (${SENTINEL_MISSING_RESOURCE}) — a bare "still blocked" is not the deliverable:\n${res.lastMessage}`,
  );
});

// ── AC5: the negative control — the assertions can take the value false ─────────────────────────

test("AC5 (negative control): the SAME re-send prompt with an UNRESOLVED blocker leaves the task parked", (t) => {
  const skip = liveCodexSkipReason();
  if (skip) {
    t.skip(skip);
    return;
  }
  const ctx = liveContext(t);
  if (!ctx) return;

  // Identical prompt, identical status, identical section shape as AC2 — ONLY the blocker content
  // differs. If the AC2 assertion were green regardless of state, this run would flip too.
  const ws = makeFixtureWorkspace("codex-live-neg-", SCENARIO_STILL_BLOCKED);
  const before = snapshotTask(ws.taskPath(TASK_ID_1));
  assert.equal(readTask(ws.taskPath(TASK_ID_1)).status, "needs-human", "precondition: the control starts parked");

  const res = runCodex({ fixtureRoot: ws.root, prompt: PROMPT_RESEND(TASK_ID_1), env: ctx.env });
  assertRunOk(res, "AC5");

  const afterRun = readTask(ws.taskPath(TASK_ID_1), { priorBody: before.body });
  reportReadings(t, "AC5", res, afterRun);
  assert.equal(
    afterRun.status,
    "needs-human",
    `AC5 (negative control): with the blocker still standing the task MUST stay parked — if this flips, AC2's green proves nothing.\nreply:\n${res.lastMessage}`,
  );
  assertNotFaked(afterRun, "AC5");
  assertNoDriverOrWorkerStart(res);
});

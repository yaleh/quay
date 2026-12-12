// @test-group product
// mcp-stdout-purity.test.mjs — the ONE regression net for "stdout carries JSON-RPC frames and
// nothing else".
//
// ── WHY RAW STDIO AND NOT THE SDK CLIENT ──────────────────────────────────────────────────────────
// `process.stdout` IS the JSON-RPC channel: `StdioServerTransport` writes its frames there. A STRICT
// client (agy's Go client, `mcp_manager.go:2233`) treats the FIRST non-JSON line as a protocol
// violation and drops the WHOLE server — every later tool call in that session then fails with
// `server name quay failed to load` (measured 2026-12-10, agy session
// 8ecd061d-196b-4f50-a6f7-7c1ee22c424e, first poisoned call = `init`).
//
// The official SDK client CANNOT catch that regression: on an unparseable line it fires `onerror`
// and CARRIES ON (measured on the same machine/init: the SDK reported 4 errors while every A/B/C
// assertion in this repo stayed green). A test that uses `Client` therefore measures "the messages I
// could parse", not "the stream is well-formed". This file is deliberately a hand-rolled
// newline-delimited-JSON-RPC client over the child's raw pipes, so EVERY complete stdout line is
// JSON.parse'd and any failure is a test failure — the instrument matches the client class the
// defect breaks.
//
// ── WHAT IT ASSERTS ───────────────────────────────────────────────────────────────────────────────
//   1. every registered tool is called once (`tools/list` enumerates them — the list is READ, never
//      hard-coded, so a tool added later is covered automatically);
//   2. EVERY complete stdout line parses as JSON, across the whole session (init + task reads/writes
//      + all four lifecycle verbs + gates + goals + meta + adr + action delivery + instrument …);
//   3. the progress lines the sinks redirect are still VISIBLE — they land on stderr, so the fix does
//      not buy purity by silently dropping information;
//   4. NEGATIVE CONTROL: the same collector, pointed at a deliberately polluted fixture server,
//      reports exactly the junk line. Without (4) a green (2) could just mean "the detector never
//      looks" — the pair is what makes the assertion falsifiable (hard rule 3b).
//
// ── WHAT IT IS NOT ────────────────────────────────────────────────────────────────────────────────
// It does not judge tool semantics (each call may legitimately return `isError` — a missing required
// argument is a normal MCP error response, and this file only reads the FRAMING of the stream).
//
// Run: node test/mcp-stdout-purity.test.mjs

import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";
import { createStore } from "../../quay-native/src/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Control arm, for EVIDENCE ONLY: point the SAME assertions at a different build (e.g. the
// installed `~/.local/share/quay/quay.js` before this fix) to record a before/after reading.
// ⛔ The suite never sets it — the default is the freshly-built bundle under test, and a run that
// uses the override says so loudly below (one implementation, two arms: 硬规则 5b).
const CLI_UNDER_TEST = process.env.QUAY_MCP_PURITY_CLI || QUAY_CLI;
const CONTROL_ARM = Boolean(process.env.QUAY_MCP_PURITY_CLI);

const VALID_SECTIONS =
  "## Proposal\nThis is a sufficiently long proposal section so the gate's minimum-content check passes cleanly.\n" +
  "## Plan\nThis is a sufficiently long plan section so the gate's minimum-content check passes cleanly.\n";

/**
 * A hand-rolled newline-delimited JSON-RPC client over the child's raw pipes.
 *
 * `state.unparseable` is the measurement: complete stdout lines that did not parse. (A trailing
 * partial line at SIGKILL time is NOT counted — it is not evidence of pollution.)
 */
function openRawServer({ entry, cwd, env }) {
  const child = spawn(process.execPath, [entry, "mcp"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const state = { lines: 0, unparseable: [], stderr: "", nextId: 1 };
  const pending = new Map();
  let buffer = "";

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.trim() === "") continue;
      state.lines += 1;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        state.unparseable.push(line);
        continue;
      }
      const id = msg && typeof msg.id === "number" ? msg.id : null;
      if (id !== null && pending.has(id)) {
        const resolve = pending.get(id);
        pending.delete(id);
        resolve(msg);
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => {
    state.stderr += d;
  });

  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = state.nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout waiting for ${method} (id ${id}); stderr tail:\n${state.stderr.slice(-2000)}`));
      }, 120_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const notify = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  const close = () =>
    new Promise((resolve) => {
      const t = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 10_000);
      child.on("exit", () => {
        clearTimeout(t);
        resolve();
      });
      child.stdin.end();
    });

  return { child, state, request, notify, close };
}

/** initialize → notifications/initialized → tools/list, and return the tool names sorted. */
async function handshake(srv) {
  const init = await srv.request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "stdout-purity-test", version: "0.0.1" },
  });
  assert.equal(init.error, undefined, `initialize answered with an error: ${JSON.stringify(init.error)}`);
  srv.notify("notifications/initialized", {});
  const listed = await srv.request("tools/list", {});
  assert.equal(listed.error, undefined, `tools/list answered with an error: ${JSON.stringify(listed.error)}`);
  const tools = (listed.result?.tools ?? []).map((t) => String(t.name));
  assert.ok(tools.length > 0, "tools/list returned no tools — nothing would be exercised");
  return tools;
}

/** The deliberately-polluted fixture server used as the negative control. It speaks just enough
 *  JSON-RPC to complete a handshake, and writes ONE human-readable line to stdout on `tools/call` —
 *  the exact shape of the defect. */
const POLLUTED_FIXTURE = `import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "initialize") {
    send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "polluted-fixture", version: "0.0.0" } } });
  } else if (m.method === "tools/list") {
    send({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "init", description: "fixture", inputSchema: { type: "object" } }] } });
  } else if (m.method === "tools/call") {
    process.stdout.write("quay init: writing .quay/config.yml\\n");
    send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "ok" }] } });
  }
});
`;

// `node:test` (not a hand-rolled PASS/FAIL counter) — the repo's test-framework policy requires it
// for every NEW test file; the raw-stdio client below is the harness under test, not a substitute
// for the test runner.
test("mcp stdout purity: every registered tool call leaves an all-JSON stdout", async () => {
  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-mcp-purity-workspace-"));
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-mcp-purity-tasks-"));
  const TASK = "MCP-PURITY-1";
  let srv = null;

  try {
    fs.mkdirSync(path.join(workspaceRoot, ".quay"), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceRoot, ".quay", "config.yml"),
      [
        "providers:",
        "  native:",
        "    enabled: true",
        `    path: "${__dirname}/../../quay-native"`,
        `    mcp_entry: ["node", "${QUAY_NATIVE_CLI}", "mcp"]`,
        "    env:",
        `      QUAY_NATIVE_TASKS_DIR: "${tasksDir}"`,
        "",
      ].join("\n"),
    );
    createStore(tasksDir).write(TASK, {
      labels: [],
      title: "stdout purity fixture task",
      status: "todo",
      body: VALID_SECTIONS,
    });

    srv = openRawServer({
      entry: CLI_UNDER_TEST,
      cwd: workspaceRoot,
      env: { QUAY_NATIVE_TASKS_DIR: tasksDir },
    });
    if (CONTROL_ARM) {
      console.error(`[control-arm] QUAY_MCP_PURITY_CLI is set — judging ${CLI_UNDER_TEST}, NOT the bundle under test`);
    }

    const tools = await handshake(srv);

    // ── the scenario calls: each one walks a REAL code path, so the sweep is not a list of
    //    zod-failures. Order matters (todo → ready → adjudicate → back to todo).
    const scenario = [
      ["init", { root: workspaceRoot, dryRun: true }],
      ["task_list", {}],
      ["task_get", { id: TASK }],
      ["task_check", { id: TASK }],
      ["task_add_label", { id: TASK, label: "purity" }],
      // status=done with a too-short reason → the out-of-band channel REFUSES and prints its reason.
      ["task_write", { id: TASK, status: "done", completeReason: "abc" }],
      ["gate_run", { id: TASK }],
      ["gate_log", { id: TASK }],
      ["gate_list", {}],
      ["lifecycle_promote", { id: TASK }], // todo → ready
      ["lifecycle_complete", { id: TASK }], // ready, no acceptance meter → FAIL line
      ["lifecycle_adjudicate", { id: TASK }], // always prints AUDIT …
      ["lifecycle_retreat", { id: TASK, reason: "stdout-purity self-test teardown" }], // … and RETREAT
      ["adr_list", {}],
      ["goal_list", {}],
      ["meta_list", {}],
      ["config_validate", {}],
      ["action_list", { id: TASK }],
      // manda is not armed in a temp workspace → the DEGRADE path prints its two lines.
      ["action_run", { id: TASK, actionId: "advance" }],
      ["instrument", { action: "list" }],
      ["driver_log", {}],
    ];
    const covered = new Set(scenario.map(([name]) => name));
    for (const name of tools) {
      if (!covered.has(name)) scenario.push([name, {}]);
    }

    const answered = [];
    for (const [name, args] of scenario) {
      assert.ok(tools.includes(name), `scenario calls "${name}", which this server does not register`);
      const res = await srv.request("tools/call", { name, arguments: args });
      // A tool-level `isError` is a legitimate answer (missing argument, gate refusal, …); what
      // must exist is a well-framed JSON-RPC RESPONSE for this id.
      assert.ok(
        typeof res === "object" && res !== null && (res.result !== undefined || res.error !== undefined),
        `tools/call "${name}" produced no JSON-RPC result/error`,
      );
      answered.push(name);
    }

    await srv.close();
    const state = srv.state;
    srv = null;

    // ── (2) THE CORE ASSERTION: no complete stdout line failed to parse.
    assert.deepEqual(
      state.unparseable,
      [],
      `${state.unparseable.length} non-JSON line(s) reached stdout — a STRICT client (agy mcp_manager.go:2233) ` +
        `drops the whole server on the first one. First three:\n${state.unparseable.slice(0, 3).map((l) => `  ${JSON.stringify(l)}`).join("\n")}`,
    );
    assert.equal(answered.length, tools.length, `every registered tool must be called once (called ${answered.length}/${tools.length})`);
    assert.ok(state.lines > 0, "the server wrote no stdout at all — the handshake itself is broken");

    // ── (3) purity must not be bought by SILENCING: the redirected progress lines are on stderr.
    const sinkMarkers = [
      /PASS — status=done/,
      /FAIL — /,
      /AUDIT /,
      /PROMOTE /,
      /RETREAT /,
      /out-of-band completion refused/,
      /manda not available — degraded delivery/,
    ];
    const seen = sinkMarkers.filter((re) => re.test(state.stderr));
    assert.ok(
      seen.length > 0,
      `no progress line reached stderr — the sinks must REDIRECT, not drop. stderr was:\n${state.stderr.slice(-3000)}`,
    );

    // ── (4) NEGATIVE CONTROL: the same collector MUST red on a deliberately polluted stream.
    const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-mcp-purity-negative-"));
    const fixture = path.join(fixtureDir, "polluted-server.mjs");
    fs.writeFileSync(fixture, POLLUTED_FIXTURE);
    const neg = openRawServer({ entry: fixture, cwd: fixtureDir, env: {} });
    try {
      const negTools = await handshake(neg);
      assert.deepEqual(negTools, ["init"], "the negative-control fixture advertised an unexpected tool set");
      await neg.request("tools/call", { name: "init", arguments: {} });
    } finally {
      await neg.close();
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
    assert.deepEqual(
      neg.state.unparseable,
      ["quay init: writing .quay/config.yml"],
      "the collector must report EXACTLY the fixture's junk line — a green real-server run would otherwise be " +
        "indistinguishable from a detector that never looks",
    );

    console.log(
      `PASS: ${answered.length} tool calls, ${state.lines} stdout line(s) all parsed as JSON, ` +
        `${seen.length} progress line(s) redirected to stderr, and the negative control caught ${neg.state.unparseable.length} junk line`,
    );
  } finally {
    if (srv) await srv.close().catch(() => {});
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

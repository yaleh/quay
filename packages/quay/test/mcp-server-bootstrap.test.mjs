// @test-group product
// Regression for finding `semantic-dedup-scan|start-mcp-server-bootstrap`
// (`.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1797348992009`): the stdio bootstrap tail was copy-pasted into Core and all
// three Providers and had already drifted — quay-backlog never got the stdin-EOF shutdown the other
// three got in gap-suite-speedup (39cca37ec, "src fix, all 3 packages").
//
// Both halves are asserted, and neither alone would be a measurement:
//   · BEHAVIOR — the shared bootstrap really does close the transport on stdin EOF, which is what
//     runs the caller's resource cleanup. A source-level "it calls the helper" assertion alone
//     would be satisfied by a helper that does nothing.
//   · CARRIER — every production `mcp-server.ts` routes that tail through the shared module and
//     hand-rolls neither the transport nor an EOF handler. The behavior half alone would still pass
//     on a tree where a Provider had drifted back out of the shared bootstrap.
//
// SECOND FINDING in the same family — `semantic-dedup-scan|mcp-server-bootstrap`, runId
// `semantic-dedup-scan-1798112340226`: after the tail was shared, the HEAD (`new McpServer({ name,
// version })`, the `provider://manifest` registerResource block, and the stdout guard Core alone
// installed) was still copy-pasted, with the same divergence (only Core redirected `console.log`
// onto stderr). The same two halves now hold the head: BEHAVIOR over a real in-memory protocol
// handshake, CARRIER over every entrypoint's code positions.
//
// Run: node --experimental-strip-types --test packages/quay/test/mcp-server-bootstrap.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectStdioServer, createMcpServer } from "../src/mcp-server-bootstrap.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { codeOnlyText } from "../../../plugin/scripts/source-text-lib.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, "..", "..", "..");

test("stdin EOF closes the transport, which runs the caller's resource cleanup", async () => {
  const connected = [];
  const server = {
    connect: async (transport) => {
      connected.push(transport);
    },
  };

  const stdinBefore = new Set(process.stdin.listeners("close"));
  const sigtermBefore = new Set(process.listeners("SIGTERM"));
  const sigintBefore = new Set(process.listeners("SIGINT"));

  let cleanups = 0;
  const transport = await connectStdioServer(server, {
    closeResources: async () => {
      cleanups += 1;
    },
    handleSignals: true,
  });

  assert.equal(connected.length, 1, "the server must be connected to exactly one transport");
  assert.equal(connected[0], transport, "the returned transport must be the one that was connected");

  const addedStdin = process.stdin.listeners("close").filter((l) => !stdinBefore.has(l));
  assert.equal(addedStdin.length, 1, "connectStdioServer must install exactly one stdin EOF handler");

  // Nothing in the SDK turns stdin EOF into a transport close — StdioServerTransport only watches
  // stdin for 'data'/'error'. This emit is that EOF, and `cleanups` is the only observable proof
  // that the wiring reaches the caller's cleanup.
  process.stdin.emit("close");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cleanups, 1, "stdin EOF must close the transport, which runs closeResources");

  // Signal arm: wiring only. Never emitted — a synthetic SIGTERM here would call process.exit and
  // take the test runner with it.
  const addedTerm = process.listeners("SIGTERM").filter((l) => !sigtermBefore.has(l));
  const addedInt = process.listeners("SIGINT").filter((l) => !sigintBefore.has(l));
  assert.equal(addedTerm.length, 1, "handleSignals must add exactly one SIGTERM handler");
  assert.equal(addedInt.length, 1, "handleSignals must add exactly one SIGINT handler");

  // Leave this process's own signal/stdin state exactly as we found it, so these handlers cannot
  // leak into (and silently alter) the rest of the file or the runner's teardown.
  for (const l of addedTerm) process.removeListener("SIGTERM", l);
  for (const l of addedInt) process.removeListener("SIGINT", l);
  for (const l of addedStdin) process.stdin.removeListener("close", l);
});

test("handleSignals defaults OFF: a bare connect adds no process-level signal handlers", async () => {
  const sigtermBefore = process.listeners("SIGTERM").length;
  const sigintBefore = process.listeners("SIGINT").length;
  const stdinBefore = new Set(process.stdin.listeners("close"));

  await connectStdioServer({ connect: async () => {} });

  assert.equal(process.listeners("SIGTERM").length, sigtermBefore, "no SIGTERM handler without handleSignals");
  assert.equal(process.listeners("SIGINT").length, sigintBefore, "no SIGINT handler without handleSignals");

  // The EOF handler is unconditional (it is the whole point of the bootstrap); drop the one this
  // test added so the process is left as we found it.
  for (const l of process.stdin.listeners("close")) {
    if (!stdinBefore.has(l)) process.stdin.removeListener("close", l);
  }
});

// The production carriers of the shared bootstrap. Listed explicitly (not readdir'd) so this test
// states exactly which files it holds to the contract — and so it cannot silently widen to a
// directory scan.
const PRODUCTION_CARRIERS = [
  "packages/quay/src/mcp-server.ts",
  "packages/quay-native/src/mcp-server.ts",
  "packages/quay-github/src/mcp-server.ts",
  "packages/quay-backlog/src/mcp-server.ts",
];

test("every production mcp-server.ts routes the stdio tail through the one shared bootstrap", () => {
  const drift = [];
  for (const rel of PRODUCTION_CARRIERS) {
    const file = path.join(repoRoot, rel);
    assert.ok(fs.existsSync(file), `${rel} must exist — the carrier list is stale`);
    // Judged on CODE positions only: a comment that explains the shutdown must not be able to
    // satisfy (or trip) any of these three judgments (硬规则 2).
    const code = codeOnlyText(fs.readFileSync(file, "utf8"));

    if (!/\bconnectStdioServer\s*\(/.test(code)) {
      drift.push(`${rel}: never calls connectStdioServer()`);
    }
    if (/new\s+StdioServerTransport\s*\(/.test(code)) {
      drift.push(`${rel}: constructs its own StdioServerTransport instead of using the shared bootstrap`);
    }
    if (/process\.stdin\s*\.\s*on\s*\(\s*["']close["']/.test(code)) {
      drift.push(`${rel}: hand-rolls its own stdin EOF handler`);
    }
  }
  assert.deepEqual(drift, [], `stdio bootstrap drift:\n${drift.join("\n")}`);
});

// ── Head scaffolding: finding `semantic-dedup-scan|mcp-server-bootstrap` (runId
// `semantic-dedup-scan-1798112340226`). The tail above was already shared; the HEAD was still four
// hand-pasted copies — `new McpServer({ name, version: "0.0.1" })`, the `provider://manifest`
// registerResource block (3 byte-identical copies), and the stdout guard, which only Core had. Same
// judgment shape as the tail: behavior + carrier, neither alone a measurement.

test("createMcpServer: the stdout guard is installed, writes to stderr, and does not stack", async () => {
  const origLog = console.log;
  const origStderrWrite = process.stderr.write;
  const errChunks = [];
  try {
    process.stderr.write = (chunk) => {
      errChunks.push(String(chunk));
      return true;
    };
    // Two calls, one guard: a second call must not wrap the first (that would double every line).
    createMcpServer({ name: "quay-guard-probe" });
    createMcpServer({ name: "quay-guard-probe" });
    console.log("bare %s %d", "log", 7);
  } finally {
    console.log = origLog;
    process.stderr.write = origStderrWrite;
  }

  assert.equal(
    errChunks.join(""),
    "bare log 7\n",
    "createMcpServer must point console.log at stderr (util.format substitution intact), exactly once"
  );
});

test("createMcpServer: name/version and the provider://manifest resource are observable over the protocol", async () => {
  const manifest = { name: "quay-probe", version: "9.9.9", capabilities: {} };
  const origLog = console.log;
  let server;
  try {
    server = createMcpServer({ name: "quay-probe", manifest: () => manifest });
  } finally {
    console.log = origLog;
  }

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "quay-probe-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    // The handshake is the only place the advertised identity is observable — asserting the
    // literal in the source would pass on a server that never advertises it.
    assert.deepEqual(client.getServerVersion(), { name: "quay-probe", version: "0.0.1" });

    const listed = await client.listResources();
    assert.deepEqual(
      listed.resources.map((r) => r.uri),
      ["provider://manifest"],
      "a Provider's server must expose exactly the one shared provider://manifest resource"
    );

    const read = await client.readResource({ uri: "provider://manifest" });
    assert.equal(read.contents.length, 1);
    assert.equal(read.contents[0].mimeType, "application/json");
    assert.deepEqual(JSON.parse(read.contents[0].text), manifest);
  } finally {
    await client.close();
  }
});

test("createMcpServer: no manifest reader means no provider://manifest (Core registers its proxy variant later)", async () => {
  const origLog = console.log;
  let server;
  try {
    server = createMcpServer({ name: "quay-core-probe" });
  } finally {
    console.log = origLog;
  }

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "quay-core-probe-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    // The SDK only advertises the `resources` capability once something is registered, so its
    // ABSENCE is the protocol-level proof that createMcpServer registered no manifest resource
    // (calling resources/list would just be -32601, which says nothing about what was registered).
    assert.equal(
      client.getServerCapabilities()?.resources,
      undefined,
      "without a manifest reader createMcpServer must register no resources (Core adds its proxy later)"
    );
  } finally {
    await client.close();
  }
});

test("every production mcp-server.ts builds its server with createMcpServer — no copy of the head scaffolding", () => {
  const drift = [];
  for (const rel of PRODUCTION_CARRIERS) {
    const code = codeOnlyText(fs.readFileSync(path.join(repoRoot, rel), "utf8"));

    if (!/\bcreateMcpServer\s*\(/.test(code)) {
      drift.push(`${rel}: never calls createMcpServer()`);
    }
    if (/new\s+McpServer\s*\(/.test(code)) {
      drift.push(`${rel}: constructs its own McpServer instead of using the shared bootstrap`);
    }
    if (/console\s*\.\s*log\s*=/.test(code)) {
      drift.push(`${rel}: installs its own console.log guard instead of the shared one`);
    }
    if (/JSON\s*\.\s*stringify\s*\(\s*readManifest\s*\(/.test(code)) {
      drift.push(`${rel}: serializes its own provider://manifest body instead of passing the reader to createMcpServer`);
    }
  }
  assert.deepEqual(drift, [], `MCP head scaffolding drift:\n${drift.join("\n")}`);
});

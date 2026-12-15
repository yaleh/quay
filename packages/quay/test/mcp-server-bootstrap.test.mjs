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
// Run: node --experimental-strip-types --test packages/quay/test/mcp-server-bootstrap.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectStdioServer } from "../src/mcp-server-bootstrap.ts";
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

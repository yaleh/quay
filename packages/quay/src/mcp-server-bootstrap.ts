// mcp-server-bootstrap.ts — the ONE stdio bootstrap that Core's and every Provider's
// `mcp-server.ts` connect through.
//
// WHY (finding `semantic-dedup-scan|start-mcp-server-bootstrap`, carrier
// `.quay/routine-findings.jsonl`, runId `semantic-dedup-scan-1797348992009`): each
// `mcp-server.ts` hand-pasted the same tail — `new StdioServerTransport()` →
// `server.connect()` → stdin-EOF shutdown → optional signal cleanup. The copies drifted:
// gap-suite-speedup (39cca37ec, whose own message says "src fix, all 3 packages") landed the
// stdin-EOF shutdown in Core, quay-native and quay-github but never in quay-backlog, which had
// no EOF shutdown at all. Extracting the tail makes that divergence structurally impossible
// instead of a review item: a Provider cannot forget a handler it never writes.
//
// MEASURED, so the value is not overstated: for a single-process Provider holding no live
// handle, the absent handler is LATENT on today's Node — `StdioClientTransport.close()` against
// quay-backlog measured 9ms with the driven arms at 9-12ms (2026-12-15). It becomes load-bearing
// the moment the process holds a handle across disconnect: Core's spawned Provider children (the
// measured 2028ms→65ms case), or a Provider's own child spawn mid-call.
//
// The handler itself is needed because the SDK's StdioServerTransport only watches stdin for
// 'data'/'error', never 'end'/'close'. A server whose event loop still holds a live handle never
// drains on disconnect, so the SDK client's StdioClientTransport.close() falls back to its 2s
// SIGTERM (then 2s SIGKILL) — orphaning whatever the killed process left behind.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

/** The part of {@link McpServer} the bootstrap needs — a real server, or a test stub. */
export type StdioConnectable = Pick<McpServer, "connect">;

export interface StdioBootstrapOptions {
  /**
   * Best-effort cleanup for resources this process owns (e.g. Core's spawned
   * Provider child processes). Runs when the transport closes, and — with
   * `handleSignals` — on SIGTERM/SIGINT before exiting.
   */
  closeResources?: () => Promise<void>;
  /**
   * Exit on SIGTERM/SIGINT after `closeResources`. Core sets this because it owns
   * child processes that a bare signal death would orphan; a single-process
   * Provider keeps the default signal disposition.
   */
  handleSignals?: boolean;
}

/**
 * Connect `server` to a stdio transport and install the shared shutdown wiring:
 *
 *   1. `closeResources` (if given) runs when the transport closes;
 *   2. stdin EOF closes the transport — which is what runs step 1;
 *   3. with `handleSignals`, SIGTERM/SIGINT close resources then exit 0.
 *
 * Returns the transport (callers that need to log after connect can, but nothing
 * downstream should re-wire close/shutdown handling on it).
 */
export async function connectStdioServer(
  server: StdioConnectable,
  options: StdioBootstrapOptions = {}
): Promise<StdioServerTransport> {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const { closeResources, handleSignals = false } = options;

  if (closeResources) {
    transport.onclose = () => {
      void closeResources();
    };
  }

  process.stdin.on("close", () => {
    void transport.close();
  });

  if (closeResources && handleSignals) {
    // If the SDK client's close() SIGTERMs us (its 2s grace elapsed before the
    // stdin-EOF cleanup finished — possible under load), close resources and exit
    // rather than dying mid-cleanup. SIGKILL is uncatchable, so this is the last
    // hand we get.
    for (const sig of ["SIGTERM", "SIGINT"] as const) {
      process.on(sig, () => {
        void closeResources().finally(() => process.exit(0));
      });
    }
  }

  return transport;
}

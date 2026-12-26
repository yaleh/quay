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
//
// SECOND EXTRACTION (finding `semantic-dedup-scan|mcp-server-bootstrap`, same carrier, runId
// `semantic-dedup-scan-1798112340226`): after the tail was shared, the ENTRY scaffolding around it
// was still four hand-pasted copies that had drifted the SAME way — the `new McpServer({ name,
// version: "0.0.1" })` head, the `provider://manifest` registerResource block (3 byte-identical
// copies), and the stdout guard, which only Core had: Core monkey-patched `console.log` onto stderr
// because ITS imports (runInit etc.) print on startup, while a Provider with the same stray
// `console.log` would write a non-JSON line into the JSON-RPC stream and get dropped by a STRICT
// client (agy's `mcp_manager.go`). Divergence by copy-paste again ⇒ same fix at the other end of the
// file: {@link createMcpServer} is the only supported way to get a server, so the guard, the name
// handshake and the manifest resource cannot be forgotten by a new Provider.
//
// Measured scope, so the claim is not overstated: the three Providers never call `console.log`
// today, so the guard is LATENT there (it changes nothing observable) and becomes load-bearing the
// first time a Provider's code path prints — e.g. a Core module it imports (Providers already import
// `quay/adr-store`, `task-list-content.ts`, the acceptance runner).

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { format } from "node:util";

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

/**
 * Point `console.log` at stderr for the rest of this process.
 *
 * stdout IS the JSON-RPC channel here (`StdioServerTransport` writes frames there), so one bare
 * `console.log` — ours, a dependency's, or a future edit's — makes a STRICT MCP client treat the
 * stream as malformed and drop the whole server (measured 2026-12-10 in agy session
 * 8ecd061d-196b-4f50-a6f7-7c1ee22c424e: `server name quay failed to load`, first poisoned call
 * `init`). Named sinks (`runInit`'s `log`, `LifecycleArgs.log`, `deliverTrigger`'s `log`) cover the
 * sites we know about; this guard covers the NEXT one, and loses nothing — the line still arrives,
 * on stderr, next to every other diagnostic. `format` keeps `%s`/`%o` substitution and object
 * inspection identical to `console.log`.
 *
 * Assigns from scratch on every call (never wraps the previous value, so repeated calls cannot
 * stack); it is exported so a test or a non-`createMcpServer` embedder can install it directly.
 */
export function installStdoutGuard(): void {
  console.log = (...args: unknown[]): void => {
    process.stderr.write(`${format(...args)}\n`);
  };
}

export interface McpServerBootstrapOptions {
  /** The server name advertised to the MCP client — `quay-core`, `quay-native`, … */
  name: string;
  /** Advertised server version. Providers all speak the same ABI today, so `0.0.1`. */
  version?: string;
  /**
   * The Provider's static self-declaration (its `readManifest`). When supplied, the
   * `provider://manifest` resource is registered from the shared definition. Core passes
   * nothing: its `provider://manifest` is a PROXY to the enabled Provider(s), registered
   * later (one real resource per Provider), not a static file.
   */
  manifest?: () => unknown;
}

/**
 * Create the MCP server every entrypoint serves from — the STEP BEFORE
 * {@link connectStdioServer}, with the shared scaffolding applied:
 *
 *   1. {@link installStdoutGuard} first, so no registration code can print into the channel;
 *   2. `new McpServer({ name, version })`;
 *   3. `provider://manifest` (proposal §7, required by the ABI) when a `manifest` reader is given.
 *
 * Call it as the FIRST statement of `startMcpServer`: `const server = createMcpServer(…)`. A new
 * Provider that copies an old entrypoint inherits the guard by construction — it cannot forget a
 * step it never writes (硬规则 3b: the drift used to be invisible because the missing guard and a
 * correct one both "worked" against lenient clients).
 */
export function createMcpServer(options: McpServerBootstrapOptions): McpServer {
  installStdoutGuard();

  const server = new McpServer({
    name: options.name,
    version: options.version ?? "0.0.1",
  });

  const readManifest = options.manifest;
  if (readManifest) {
    server.registerResource(
      "manifest",
      "provider://manifest",
      { description: `${options.name}'s static self-declaration (provider.yml)` },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(readManifest(), null, 2),
          },
        ],
      })
    );
  }

  return server;
}

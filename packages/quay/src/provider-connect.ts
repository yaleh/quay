// provider-connect.ts — the SINGLE resolve-config→connect-provider path
// (task gap-routine-semantic-dedup-scan-provider-connect-quad).
//
// The routine `semantic-dedup-scan` (runId `semantic-dedup-scan-1796485979137`,
// finding `provider-connect-quad`, verdict `real-duplication`) found the same
// resolution sequence — pick the provider entry, resolve its launch directory,
// read its mcp_entry argv, connect with its resolved env — copied FOUR times:
// `withProvider` and `connectNamedProvider` in cli/shared.ts, `connectToProvider`
// in mcp-server.ts, and `startServerUnderLock` in serve/serve.ts. The four
// bodies were byte-identical; they differed only in what each caller did with
// the connection afterwards.
//
// The per-surface RETURNS stay at their own call sites (a callback + close, a
// live named connection, `{ id, client }`, and the server + its client): that is
// surface-specific USE of a connection, not a second resolution. What moves here
// is the resolution itself, which has exactly one right answer. A fifth copy
// cannot reappear silently — `packages/quay/test/provider-connect-single-copy.test.mjs`
// counts the resolution steps in CODE positions and reds on a second one.
//
// Precedent: `provider-env.ts` (QN-045) was created the same way, for the same
// shape of defect — three Core bindings that each resolved the provider's env
// their own way until one of them silently disagreed.

import path from "node:path";
import { activeProvider, loadConfig, providerMcpEntry } from "./config.ts";
import { connectProvider, type ProviderClient } from "./provider-client.ts";
import { resolveProviderEnv } from "./provider-env.ts";

/**
 * Resolve `providerId` (or the default enabled provider) against `cfg` and
 * return a LIVE connection to it, together with the resolved provider entry.
 *
 * The CALLER owns the client and must `close()` it — this function neither
 * runs a callback nor closes on paths it does not reach (a connect failure
 * throws before a client exists).
 */
export async function connectResolvedProvider(
  cfg: ReturnType<typeof loadConfig>,
  providerId: string | undefined,
): Promise<{ client: ProviderClient; provider: ReturnType<typeof activeProvider> }> {
  const provider = activeProvider(cfg, providerId);
  const providerDir = path.resolve(cfg.workspaceRoot, provider.path ?? ".");
  const [command, ...args] = providerMcpEntry(provider);
  const client = await connectProvider({
    command,
    args,
    cwd: providerDir,
    env: resolveProviderEnv(cfg, provider),
  });
  return { client, provider };
}

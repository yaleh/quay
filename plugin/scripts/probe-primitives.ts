// probe-primitives.ts — the shared measuring primitives for the host MCP path probes
// (agy-mcp-path-probe.ts, codebuddy-mcp-path-probe.ts). A LIBRARY: it has no CLI entry and performs
// no measurement on import.
//
// WHY IT EXISTS (routine finding `dup-workspace-config-found-copied-into-two-host-probes`, routine
// `architecture-analysis`, runId `architecture-analysis-1797055551496`): archguard
// detect_duplicates group 75e83603dc376330 reported the 9-line `.quay/config.yml` ancestor walk as
// byte-identical in both probes (79 tokens / 9 statements / 9 savable lines). Both probes use it to
// decide whether the cwd a client hands the Quay MCP server carries the server's workspace rule, so
// a change to that rule applied to one copy would leave the other silently measuring the OLD rule —
// the two probes would then disagree with nothing failing.
//
// ⛔ ONE implementation, two importers. Do not re-inline this walk in a third probe: add the shared
// primitive here instead.

import fs from 'node:fs';
import path from 'node:path';

/**
 * Does a `.quay/config.yml` exist at `dir` or any ancestor? (the Quay server's workspace rule)
 *
 * Terminates AT the filesystem root: when `path.dirname(cur) === cur` there is no ancestor left, so
 * a directory tree with no workspace config anywhere above `dir` returns false rather than looping.
 */
export function workspaceConfigFound(dir: string): boolean {
  let cur = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(cur, '.quay', 'config.yml'))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}
